import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { content } from "@supportlab/core";
import { analyzeReferenceVideo, compressForAnalysis } from "@supportlab/core/content/node";
import { currentUser } from "@/lib/session";
import { withCredits } from "@/lib/aiwork";
import { getLLMFor, aiPipeline } from "@/lib/llm";
import { ffmpegPath } from "@/lib/ffmpeg";
import { apifyOn, downloadVideo, fetchReel, reelShortcode, type ReelMeta } from "@/lib/apify";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * 참고 릴스 링크 + 분석 프롬프트를 영상 분석 담당(Gemini)에게 보낸다.
 * - 인스타 릴스 링크: Apify로 공개 릴스 영상을 받아 작게 줄인 뒤 Gemini가 소리까지 본다 (영상은 바로 지움)
 * - 공개 유튜브(쇼츠) 링크: Gemini가 링크로 영상을 직접 본다
 * - 둘 다 안 되면 { needRecording, prompt } (Gemini 앱에 붙여 넣을 프롬프트)
 * 받는 것: JSON { url, answers } · 돌려주는 것: { style, cuts?, meta?, note, prompt }
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const limited = limitResponse(`reflink:${user.id}`, LIMITS.aiPerUserMin, 60_000);
  if (limited) return limited;
  const b = (await req.json().catch(() => ({}))) as { url?: unknown; answers?: unknown };
  const url = typeof b.url === "string" ? b.url.trim().slice(0, 500) : "";
  if (!/^https?:\/\//.test(url)) return Response.json({ error: "https://로 시작하는 링크를 넣어 주세요" }, { status: 400 });
  const answers = content.cleanAnswers(b.answers);
  const prompt = content.geminiReelPrompt(url, answers);
  const analyzer = getLLMFor("analyze");
  const fallback = (note: string) => Response.json({ needRecording: true, note, prompt });
  if (!analyzer.video) return fallback("영상을 볼 수 있는 AI(Gemini)가 연결되지 않았어요.");
  const rules = () => content.applyAnswers(content.fallbackStyle(undefined, answers), answers);

  // 인스타 릴스: Apify로 영상 받기
  const code = reelShortcode(url);
  if (code) {
    if (!apifyOn()) return fallback("인스타 릴스를 받아 올 Apify가 연결되지 않았어요 (APIFY_TOKEN).");
    const work = await mkdtemp(join(tmpdir(), "reel-"));
    try {
      const { videoUrl, meta } = await fetchReel(`https://www.instagram.com/reel/${code}/`);
      const src = join(work, "reel.mp4");
      await writeFile(src, await downloadVideo(videoUrl));
      const cut = await analyzeReferenceVideo(src, { workDir: work, ffmpegPath: ffmpegPath(), maxFrames: 1, maxSec: 90 }).catch(() => undefined);
      const small = await compressForAnalysis(src, join(work, "small.mp4"), { ffmpegPath: ffmpegPath(), maxSec: 60 });
      const buf = await readFile(small);
      if (buf.length > 15 * 1024 * 1024) return fallback("릴스가 길어서 링크로는 분석하지 못했어요. 앞부분을 화면 녹화해 올려 주세요.");
      const r = await withCredits(
        user.id,
        "content_draft",
        () => content.analyzeStyleAI(analyzer, { video: { mediaType: "video/mp4", data: buf.toString("base64") }, frames: [], mood: [], links: [url], refCuts: cut?.cuts, answers, context: metaLine(meta) }),
        rules,
      );
      if (r.source !== "ai") return fallback(r.note ?? "분석하지 못했어요.");
      return Response.json({ style: r.value, cuts: cut?.cuts, durationSec: cut?.durationSec, meta, note: `릴스 영상을 받아 ${aiPipeline().analyze}가 소리까지 보고 분석했어요`, prompt });
    } catch (e) {
      console.error("[reflink] 인스타 릴스 분석 실패", e instanceof Error ? e.message : e);
      return fallback(`${e instanceof Error ? e.message : "릴스를 받아 오지 못했어요"}. 화면 녹화를 올리거나 Gemini 앱에서 분석해 주세요.`);
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // 유튜브: 링크로 바로
  const yt = content.youtubeUrl(url);
  if (!yt) return fallback("이 링크는 영상을 열 수 없어요. 인스타 릴스나 유튜브 쇼츠 링크를 넣어 주세요.");
  const r = await withCredits(user.id, "content_draft", () => content.analyzeStyleAI(analyzer, { videoUrl: yt, frames: [], mood: [], links: [url], answers }), rules);
  if (r.source !== "ai") return fallback(r.note ?? "링크로 분석하지 못했어요.");
  return Response.json({ style: r.value, note: `${aiPipeline().analyze}가 링크의 영상을 소리까지 보고 분석했어요`, prompt });
}

/** 분석 AI에게 줄 참고 정보 (조회수 등은 '왜 잘 됐는지' 판단에만) */
function metaLine(m: ReelMeta): string {
  return [
    m.views !== undefined && `조회 ${m.views.toLocaleString("ko-KR")}회`,
    m.likes !== undefined && `좋아요 ${m.likes.toLocaleString("ko-KR")}개`,
    m.comments !== undefined && `댓글 ${m.comments.toLocaleString("ko-KR")}개`,
    m.durationSec !== undefined && `길이 ${Math.round(m.durationSec)}초`,
    m.music && `음악 ${m.music}`,
    m.caption && `캡션 앞부분: ${m.caption.slice(0, 200).replace(/\s+/g, " ")}`,
  ].filter(Boolean).join(" · ");
}
