import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { content } from "@supportlab/core";
import { currentUser } from "@/lib/session";
import { withCredits } from "@/lib/aiwork";
import { getLLMFor, aiPipeline } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 참고 릴스 링크 + 분석 프롬프트를 영상 분석 담당(Gemini)에게 보낸다.
 * - 공개 유튜브(쇼츠) 링크: Gemini가 링크로 영상을 직접 본다 → { style }
 * - 인스타 등 그 밖의 링크: 링크로는 영상이 열리지 않는다 → { needRecording, prompt } (Gemini 앱에 붙여 넣을 프롬프트)
 * 받는 것: JSON { url, answers }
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
  const yt = content.youtubeUrl(url);
  const analyzer = getLLMFor("analyze");
  if (!yt || !analyzer.video) {
    const why = !yt
      ? content.isInstagramUrl(url)
        ? "인스타 릴스는 링크만으로는 Gemini가 영상을 열 수 없어요."
        : "이 링크는 Gemini가 영상을 직접 열 수 없어요."
      : "영상을 볼 수 있는 AI(Gemini)가 연결되지 않았어요.";
    return Response.json({ needRecording: true, note: why, prompt });
  }
  const r = await withCredits(user.id, "content_draft", () => content.analyzeStyleAI(analyzer, { videoUrl: yt, frames: [], mood: [], links: [url], answers }), () => content.applyAnswers(content.fallbackStyle(undefined, answers), answers));
  if (r.source !== "ai") return Response.json({ needRecording: true, note: r.note ?? "링크로 분석하지 못했어요.", prompt });
  return Response.json({ style: r.value, note: `${aiPipeline().analyze}가 링크의 영상을 소리까지 보고 분석했어요`, prompt });
}
