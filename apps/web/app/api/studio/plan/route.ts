import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { content, trends, account, type llm } from "@supportlab/core";
import { findFormat } from "@/lib/reels";
import { currentUser, currentActivity } from "@/lib/session";
import { files, repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { getLLMFor, aiPipeline } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LIMIT = { ref: 6, mood: 4, subject: 4 };
const IMG = /^image\/(png|jpeg|webp|gif)$/;

/**
 * 참고 자료로 촬영 가이드 만들기.
 * multipart: planItemId, links, script, subject, idea, product, targetSec(빈 값이면 참고 릴스 길이),
 *            refCuts(JSON), frameKeys(JSON: 화면 녹화에서 뽑은 장면 사진), ref·mood·subjectImg 사진들
 * 사진은 분석에만 쓰고 저장하지 않는다. 남기는 것: 장면 목록, 분석 요약, 링크·대본·설명 글.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const limited = limitResponse(`plan:${user.id}`, LIMITS.aiPerUserMin, 60_000);
  if (limited) return limited;
  const act = await currentActivity(user.id);
  const fd = await req.formData().catch(() => null);
  if (!act?.plan || !fd) return Response.json({ error: "먼저 업로드 일정을 만들어 주세요" }, { status: 400 });
  const planItemId = String(fd.get("planItemId") ?? "");
  const item = act.plan.items.find((i) => i.id === planItemId);
  if (!item) return Response.json({ error: "콘텐츠를 찾지 못했어요" }, { status: 400 });

  const text = (k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max);
  const links = text("links", 2000).split(/\s+/).filter((l) => /^https?:\/\//.test(l)).slice(0, 5);
  const script = text("script", 2000);
  const subject = text("subject", 800);
  const idea = text("idea", 600);
  const product = text("product", 40) || item.product || act.name.split(" ")[0] || "";
  const targetSec = Number(fd.get("targetSec")) || undefined;
  const parseJson = <T,>(k: string, fallback: T): T => {
    try {
      return JSON.parse(String(fd.get(k) ?? "")) as T;
    } catch {
      return fallback;
    }
  };
  const strs = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, len)).filter(Boolean).slice(0, n);
  const t = parseJson<Record<string, unknown>>("trend", {});
  const fmt = await findFormat(typeof t.format === "string" ? t.format : undefined);
  const tone = { style: strs(t.style, 6, 60), phrases: strs(t.phrases, 10, 20), examples: strs(t.examples, 3, 140) };
  const trendKeywords = strs(t.keywords, 4, 40);
  let refCuts = parseJson<number[]>("refCuts", []).map(Number).filter((n) => Number.isFinite(n) && n > 0).slice(0, 40);
  const frameKeys = parseJson<string[]>("frameKeys", []).filter((k) => typeof k === "string" && k.startsWith(`refs/${user.id}/${planItemId}/frames/`)).slice(0, 10);

  const toImg = async (f: FormDataEntryValue): Promise<llm.LLMImage | undefined> => {
    if (!(f instanceof File) || !f.size || !IMG.test(f.type) || f.size > 3 * 1024 * 1024) return undefined;
    return { mediaType: f.type as llm.LLMImage["mediaType"], data: Buffer.from(await f.arrayBuffer()).toString("base64") };
  };
  const take = async (k: string, n: number) => (await Promise.all(fd.getAll(k).slice(0, n).map(toImg))).filter((x): x is llm.LLMImage => !!x);
  const frames = (await Promise.all(frameKeys.map((k) => files.read(k)))).filter((b): b is Buffer => !!b).map((b) => ({ mediaType: "image/jpeg" as const, data: b.toString("base64") }));
  const images: content.ShootImages = {
    ref: [...frames, ...(await take("ref", LIMIT.ref))].slice(0, 10),
    mood: await take("mood", LIMIT.mood),
    subject: await take("subjectImg", LIMIT.subject),
  };

  // 형식만 고르고 참고 릴스 화면 녹화가 없으면 형식의 컷 리듬을 쓴다
  if (fmt && !refCuts.length) refCuts = trends.formatCuts(fmt, targetSec);
  const brief: content.ShootBrief = {
    ...briefFor(act, item, product, idea || item.idea),
    refLinks: links,
    refCuts,
    script,
    subject,
    targetSec,
    trendFormat: fmt ? { name: fmt.name, hook: fmt.hook, textStyle: fmt.textStyle, structure: fmt.structure.replaceAll("{p}", product), beats: fmt.beats.map((b) => b.what.replaceAll("{p}", product)) } : undefined,
    trendTone: tone.style.length || tone.phrases.length || tone.examples.length ? tone : undefined,
  };
  const target = content.shootTargetSec(brief);
  if (fmt) brief.fallbackScenes = trends.scenesFromFormat(fmt, product, target);
  const nearest = ([15, 20, 30] as const).reduce((p, c) => (Math.abs(c - target) < Math.abs(p - target) ? c : p));
  const answers = content.cleanAnswers(parseJson<unknown>("answers", {}));
  brief.answers = answers;
  // Gemini 앱에서 받아 붙여 넣은 분석 글
  const refNotes = text("refNotes", 6000);
  if (refNotes) brief.refNotes = refNotes;
  // ① 참고 영상 분석(Gemini)이 화면 녹화 단계에서 이미 끝났으면 그 결과를 받는다
  const given = content.normalizeStyle(parseJson<unknown>("style", null));
  const who = aiPipeline();
  const notes: string[] = [];
  let analyzed = !!given;
  const r = await withCredits(
    user.id,
    "reels_plan",
    async () => {
      let style = given ? content.applyAnswers(given, answers) : undefined;
      let extra = { inputTokens: 0, outputTokens: 0 };
      // ① 영상이 없을 때: 장면 사진·분위기 사진을 분석 담당이 먼저 본다
      if (!style && (images.ref.length || images.mood.length || (links.length && !refNotes))) {
        const a = await content.analyzeStyleAI(getLLMFor("analyze"), { frames: images.ref, mood: images.mood, links, refCuts, answers });
        extra = a.usage;
        if (a.source === "ai") {
          style = a.value;
          analyzed = true;
        }
        else if (a.note) notes.push(a.note);
      }
      if (!style && (answers.caption || answers.music === "bpm" || (answers.pace && answers.pace !== "ai"))) style = content.applyAnswers(content.fallbackStyle(refCuts, answers), answers);
      // ② 기획·대본(ChatGPT): 분석은 이어받고, 찍을 대상 사진만 함께 본다
      const g = await content.planShootAI(getLLMFor("plan"), { ...brief, style }, style ? { ref: [], mood: [], subject: images.subject } : images);
      // ③ 박자: 음악 BPM이 있고 박자 컷이면 장면 길이를 박자에 맞춘다
      const bpm = g.value.analysis.bpm ?? style?.bpm;
      if (bpm && (g.value.analysis.cutOnBeat ?? style?.cutOnBeat ?? answers.music === "bpm")) {
        const snapped = content.snapToBeats(g.value.scenes.map((x) => x.durationSec), bpm, target);
        g.value.scenes = g.value.scenes.map((x, i) => ({ ...x, durationSec: snapped[i] ?? x.durationSec }));
        notes.push(`장면 길이를 ${bpm} BPM 박자에 맞췄어요.`);
      }
      return { ...g, usage: { inputTokens: g.usage.inputTokens + extra.inputTokens, outputTokens: g.usage.outputTokens + extra.outputTokens } };
    },
    () => ({
      analysis: { pace: "", hook: "", textStyle: "", mood: "", palette: [] as string[], sound: "", structure: "" },
      scenes: brief.fallbackScenes ?? content.planScenes({ title: item.title, product, targetSec: nearest }),
      caption: "",
    }),
  );

  await repo.setScenes(user.id, planItemId, r.value.scenes);
  item.shoot = { refLinks: links, script: script || undefined, subject: subject || undefined, targetSec, analysis: r.source === "ai" ? r.value.analysis : undefined, refCuts: refCuts.length ? refCuts : undefined, format: fmt?.id, trendKeywords: trendKeywords.length ? trendKeywords : undefined, styleAnswers: Object.keys(answers).length ? answers : undefined, refNotes: refNotes || undefined, by: r.source === "ai" ? { analyze: analyzed ? who.analyze : undefined, plan: who.plan } : undefined, at: new Date().toISOString() };
  // 고른 글의 단어를 기억해 다음 검색 때 비슷한 글을 위로 올린다
  if (tone.examples.length) {
    const liked = tone.examples.flatMap((t) => account.extractKeywords(t, 6)).filter((w) => !w.startsWith("@"));
    act.accountKit = { ...(act.accountKit ?? {}), trendLikes: [...new Set([...liked, ...(act.accountKit?.trendLikes ?? [])])].slice(0, 30) };
  }
  item.idea = idea || item.idea;
  item.product = product || item.product;
  if (r.value.caption && !item.caption) item.caption = r.value.caption;
  await repo.saveActivity(act);
  for (const k of frameKeys) await files.remove(k).catch(() => undefined);
  return Response.json({ ok: true, source: r.source, note: [r.note, ...notes].filter(Boolean).join(" "), scenes: r.value.scenes.length });
}
