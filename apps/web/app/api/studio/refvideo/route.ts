import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeReferenceVideo, compressForAnalysis } from "@supportlab/core/content/node";
import { content } from "@supportlab/core";
import { withCredits } from "@/lib/aiwork";
import { getLLMFor, aiPipeline } from "@/lib/llm";
import { currentUser } from "@/lib/session";
import { files, newId } from "@/lib/repo";
import { ffmpegPath } from "@/lib/ffmpeg";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * 참고 릴스 화면 녹화 분석: 컷 길이를 재고, 컷마다 장면 사진을 뽑아 둔다.
 * 받는 것: JSON { planItemId, storageKey } (직접 올린 영상) 또는 multipart { planItemId, video } (로컬 개발)
 * 돌려주는 것: { durationSec, cuts, frameKeys, style? } — 장면 사진은 촬영 가이드를 만들 때 한 번 쓰고 지운다.
 * 영상 분석 담당 AI(Gemini)가 있으면 작은 사본을 만들어 영상(소리 포함)을 직접 보게 하고, 스타일 분석(style)을 함께 돌려준다.
 * 원본 영상은 분석이 끝나면 바로 지운다.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const limited = limitResponse(`ref:${user.id}`, LIMITS.ocrPerUserMin, 60_000);
  if (limited) return limited;
  const work = await mkdtemp(join(tmpdir(), "ref-"));
  let storageKey = "";
  try {
    let planItemId = "";
    let local = "";
    let answers: unknown = {};
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const fd = await req.formData();
      planItemId = String(fd.get("planItemId") ?? "");
      try {
        answers = JSON.parse(String(fd.get("answers") ?? "{}"));
      } catch {
        answers = {};
      }
      const v = fd.get("video");
      if (!(v instanceof File) || !v.size) return Response.json({ error: "영상을 골라 주세요" }, { status: 400 });
      local = join(work, "ref.mp4");
      await writeFile(local, Buffer.from(await v.arrayBuffer()));
    } else {
      const body = (await req.json().catch(() => ({}))) as { planItemId?: string; storageKey?: string; answers?: unknown };
      answers = body.answers ?? {};
      planItemId = String(body.planItemId ?? "");
      storageKey = String(body.storageKey ?? "");
      if (!storageKey.startsWith(`refs/${user.id}/`)) return Response.json({ error: "잘못된 파일 경로예요" }, { status: 400 });
      local = await files.toLocal(storageKey);
    }
    if (!/^[\w-]{1,80}$/.test(planItemId)) return Response.json({ error: "콘텐츠를 찾지 못했어요" }, { status: 400 });
    const r = await analyzeReferenceVideo(local, { workDir: work, ffmpegPath: ffmpegPath(), maxFrames: 10, maxSec: 90 });
    const batch = newId("rf");
    const frameKeys: string[] = [];
    for (const [i, f] of r.frames.entries()) {
      const key = `refs/${user.id}/${planItemId}/frames/${batch}_${i}.jpg`;
      await files.put(key, await readFile(f), "image/jpeg");
      frameKeys.push(key);
    }
    // 영상 분석(Gemini): 영상을 직접 볼 수 있는 AI가 있을 때만. 실패해도 컷·장면 사진은 그대로 쓴다
    let style: unknown;
    let note: string | undefined;
    const analyzer = getLLMFor("analyze");
    if (analyzer.video) {
      try {
        const small = await compressForAnalysis(local, join(work, "small.mp4"), { ffmpegPath: ffmpegPath(), maxSec: 60 });
        const buf = await readFile(small);
        // 요청 하나에 실을 수 있는 크기만 (Gemini 인라인 한도 20MB 안쪽)
        if (buf.length <= 15 * 1024 * 1024) {
          const a = await withCredits(user.id, "content_draft", () => content.analyzeStyleAI(analyzer, { video: { mediaType: "video/mp4", data: buf.toString("base64") }, frames: [], mood: [], links: [], refCuts: r.cuts, answers: content.cleanAnswers(answers) }), () => content.fallbackStyle(r.cuts));
          if (a.source === "ai") style = a.value;
          note = a.source === "ai" ? `${aiPipeline().analyze}가 영상을 소리까지 보고 분석했어요` : a.note;
        } else note = "영상이 커서 장면 사진으로만 분석해요";
      } catch (e) {
        console.error("[refvideo] 영상 분석 실패", e);
        note = "영상 분석에 실패해 장면 사진으로만 분석해요";
      }
    }
    return Response.json({ durationSec: r.durationSec, cuts: r.cuts, frameKeys, style, note });
  } catch (e) {
    console.error("[refvideo] 분석 실패", e);
    return Response.json({ error: "영상을 읽지 못했어요. 화면 녹화 파일(mp4·mov)인지 확인해 주세요." }, { status: 400 });
  } finally {
    if (storageKey) await files.remove(storageKey).catch(() => undefined);
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
