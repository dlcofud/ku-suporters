import { describe, expect, it } from "vitest";
import { OpenAIClient, AnthropicClient, GeminiClient, type LLMClient, type LLMRequest } from "../src/llm/index.js";
import { analyzeStyleAI, normalizeStyle, applyAnswers, fallbackStyle } from "../src/content/style.js";
import { snapToBeats, cleanAnswers, youtubeUrl, isInstagramUrl, geminiReelPrompt } from "../src/content/style-shared.js";
import { planShootAI, type ShootBrief } from "../src/content/ai.js";
import { fallbackDirection } from "../src/content/direction.js";

const okJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const video = { mediaType: "video/mp4" as const, data: "AAAA" };
const img = { mediaType: "image/jpeg" as const, data: "BB" };

describe("OpenAI(ChatGPT) 클라이언트", () => {
  it("Responses API로 구조화 출력을 요청하고 영상은 빼고 보낸다", async () => {
    let sent: Record<string, unknown> = {};
    const c = new OpenAIClient("k", "gpt-test", {
      fetchImpl: (async (url: string, init: RequestInit) => {
        expect(url).toBe("https://api.openai.com/v1/responses");
        expect((init.headers as Record<string, string>).authorization).toBe("Bearer k");
        sent = JSON.parse(String(init.body));
        return okJson({ status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: '{"a":1}' }] }], usage: { input_tokens: 12, output_tokens: 3 } });
      }) as typeof fetch,
    });
    const r = await c.complete({ system: "s", user: "u", maxOutputTokens: 100, schema: { type: "object" }, images: [video, img] });
    expect(r).toMatchObject({ text: '{"a":1}', inputTokens: 12, outputTokens: 3, finishReason: "STOP" });
    expect(sent.text).toEqual({ format: { type: "json_schema", name: "result", schema: { type: "object" }, strict: true } });
    const content = (sent.input as { content: { type: string }[] }[])[0]!.content;
    expect(content.map((x) => x.type)).toEqual(["input_image", "input_text"]);
    expect(sent.store).toBe(false);
  });
  it("거절·키 오류를 한국어로 알린다", async () => {
    const refuse = new OpenAIClient("k", "m", { fetchImpl: (async () => okJson({ output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] })) as unknown as typeof fetch });
    await expect(refuse.complete({ system: "", user: "", maxOutputTokens: 10 })).rejects.toThrow("처리하지 않았어요");
    const bad = new OpenAIClient("k", "m", { fetchImpl: (async () => new Response("x", { status: 401 })) as unknown as typeof fetch });
    await expect(bad.complete({ system: "", user: "", maxOutputTokens: 10 })).rejects.toThrow("OPENAI_API_KEY");
  });
  it("Claude에도 영상은 보내지 않고, Gemini는 영상을 그대로 보낸다", async () => {
    let claudeBody: { messages: { content: { type: string }[] }[] } | undefined;
    const claude = new AnthropicClient("k", "m", { fetchImpl: (async (_u: string, i: RequestInit) => { claudeBody = JSON.parse(String(i.body)); return okJson({ content: [{ type: "text", text: "{}" }] }); }) as unknown as typeof fetch });
    await claude.complete({ system: "", user: "u", maxOutputTokens: 10, images: [video, img] });
    expect(claudeBody!.messages[0]!.content.map((x) => x.type)).toEqual(["image", "text"]);
    let gem: { contents: { parts: Record<string, { mime_type?: string }>[] }[] } | undefined;
    const g = new GeminiClient("k", "m", { fallbackModels: [], fetchImpl: (async (_u: string, i: RequestInit) => { gem = JSON.parse(String(i.body)); return okJson({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }); }) as unknown as typeof fetch });
    expect(g.video).toBe(true);
    await g.complete({ system: "", user: "u", maxOutputTokens: 10, images: [video] });
    expect(gem!.contents[0]!.parts[0]!.inline_data!.mime_type).toBe("video/mp4");
  });
});

describe("스타일 질문·박자", () => {
  it("모르는 답은 버리고 BPM은 박자 모드에서만 남긴다", () => {
    expect(cleanAnswers({ pace: "fast", caption: "weird", music: "bpm", bpm: "128" })).toEqual({ pace: "fast", music: "bpm", bpm: 128 });
    expect(cleanAnswers({ music: "none", bpm: 120 })).toEqual({ music: "none" });
  });
  it("장면 길이를 박자 배수로 맞추고 총 길이를 지킨다", () => {
    const out = snapToBeats([1.3, 2.1, 1.7, 3], 120, 8);
    out.forEach((d) => expect(Math.round(d / 0.5 * 100) / 100 % 1).toBe(0));
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(8, 5);
    // 아주 빠른 곡은 2박 단위
    const fast = snapToBeats([1, 1], 180, 2);
    fast.forEach((d) => expect(d).toBeGreaterThanOrEqual(0.66));
    expect(snapToBeats([2, 2], 0)).toEqual([2, 2]);
  });
});

describe("참고 영상 분석 (Gemini 역할)", () => {
  const raw = { pace: "평균 0.8초", hook: "결과부터", textStyle: "가운데 큰 자막", mood: "밝음", palette: ["#112233", "red"], sound: "팝", structure: "결과→과정", bpm: 124, cutOnBeat: true, captionStyle: "pop", captionPos: "middle", transitions: ["cut", "flash", "spin"], sections: [{ startSec: 0, endSec: 1, role: "hook", what: "결과 화면" }], keep: ["결과부터 보여 주기"] };
  it("분석 결과를 검사하고 사용자 답을 우선한다", () => {
    const a = normalizeStyle(raw)!;
    expect(a).toMatchObject({ bpm: 124, cutOnBeat: true, captionStyle: "pop", captionPos: "middle", transitions: ["cut", "flash"], palette: ["#112233"] });
    expect(applyAnswers(a, { caption: "minimal", music: "none" })).toMatchObject({ captionStyle: "minimal", cutOnBeat: false });
    expect(normalizeStyle({ pace: "x" })).toBeUndefined();
    expect(fallbackStyle([1, 1, 2], { music: "bpm", bpm: 100 })).toMatchObject({ pace: "컷 3개, 평균 1.3초", bpm: 100, cutOnBeat: true });
  });
  it("영상을 보는 모델엔 영상을, 못 보는 모델엔 장면 사진을 보낸다", async () => {
    const seen: LLMRequest[] = [];
    const mk = (videoOk: boolean): LLMClient => ({ model: "m", tier: "paid", vision: true, video: videoOk, async complete(req) { seen.push(req); return { text: JSON.stringify(raw), inputTokens: 5, outputTokens: 5, model: "m" }; } });
    const r1 = await analyzeStyleAI(mk(true), { video, frames: [img, img], mood: [img], links: [] });
    expect(seen[0]!.images!.map((x) => x.mediaType)).toEqual(["video/mp4", "image/jpeg"]);
    expect(seen[0]!.system).toContain("영상을 처음부터 끝까지");
    expect(r1.source).toBe("ai");
    const r2 = await analyzeStyleAI(mk(false), { video, frames: [img, img], mood: [], links: [] });
    expect(seen[1]!.images).toHaveLength(2);
    expect(r2.note).toContain("영상 없이");
  });
  it("자료가 없으면 AI를 부르지 않고 답으로만 정한다", async () => {
    const llm: LLMClient = { model: "m", tier: "paid", async complete() { throw new Error("불리면 안 됨"); } };
    const r = await analyzeStyleAI(llm, { frames: [], mood: [], links: [], answers: { caption: "box" } });
    expect(r).toMatchObject({ source: "rules", value: { captionStyle: "box" } });
  });
});

describe("이어받기: 분석 → 기획 → 편집", () => {
  const brief: ShootBrief = { activityName: "서포터즈", format: "reels", title: "루틴", purpose: "일상", product: "이어폰", refLinks: [], targetSec: 6 };
  const scene = (i: number) => ({ role: "demo", shot: "close_up", durationSec: 2, what: `장면 ${i}`, how: "고정", angle: "eye", move: "still", line: "", onScreenText: "집중", props: "", light: "", tip: "" });
  it("기획 AI는 분석을 다시 하지 않고 이어받는다", async () => {
    const seen: LLMRequest[] = [];
    const planner: LLMClient = { model: "gpt", tier: "paid", vision: true, async complete(req) { seen.push(req); return { text: JSON.stringify({ analysis: { pace: "기획이 쓴 리듬", hook: "", textStyle: "", mood: "", palette: [], sound: "", structure: "" }, scenes: [0, 1, 2].map(scene), caption: "" }), inputTokens: 1, outputTokens: 1, model: "gpt" }; } };
    const style = normalizeStyle({ pace: "영상 리듬", hook: "결과부터", textStyle: "", mood: "", palette: [], sound: "", structure: "", bpm: 120, cutOnBeat: true, captionStyle: "pop", captionPos: "top", transitions: ["cut"], sections: [], keep: [] })!;
    const r = await planShootAI(planner, { ...brief, style, answers: { pace: "fast" } }, { ref: [], mood: [], subject: [img] });
    expect(seen[0]!.user).toContain("영상 리듬");
    expect(seen[0]!.system).toContain("다시 분석하지 말고");
    expect(r.value.analysis).toMatchObject({ pace: "영상 리듬", bpm: 120, captionStyle: "pop" });
  });
  it("편집 기본 연출도 영상에서 확인한 자막·전환을 따른다", () => {
    const d = fallbackDirection([{ role: "hook", onScreenText: "a", durationSec: 1 }, { role: "demo", onScreenText: "b", durationSec: 1 }, { role: "result", onScreenText: "c", durationSec: 1 }], "pov", "", "#FFE45C", { captionStyle: "minimal", captionPos: "top", transitions: ["fade"] });
    expect(d).toMatchObject({ captionStyle: "minimal", captionPos: "top" });
    expect(d.scenes.slice(1).map((s) => s.transition)).toEqual(["fade", "fade"]);
  });
});

describe("링크 + 프롬프트 → Gemini", () => {
  it("유튜브·쇼츠 주소를 Gemini가 읽는 모양으로 바꾸고, 인스타는 구분한다", () => {
    expect(youtubeUrl("https://www.youtube.com/shorts/abcDEF12345?feature=share")).toBe("https://www.youtube.com/watch?v=abcDEF12345");
    expect(youtubeUrl("https://youtu.be/abcDEF12345")).toBe("https://www.youtube.com/watch?v=abcDEF12345");
    expect(youtubeUrl("https://m.youtube.com/watch?v=abcDEF12345")).toBe("https://www.youtube.com/watch?v=abcDEF12345");
    expect(youtubeUrl("https://www.instagram.com/reel/Cx1/")).toBeUndefined();
    expect(youtubeUrl("아무말")).toBeUndefined();
    expect(isInstagramUrl("https://www.instagram.com/reel/Cx1/")).toBe(true);
    expect(isInstagramUrl("https://evil.com/instagram.com")).toBe(false);
  });
  it("Gemini 앱 프롬프트에 링크·고른 답·녹화 첨부 안내가 들어간다", () => {
    const p = geminiReelPrompt("https://www.instagram.com/reel/Cx1/", { pace: "fast", music: "bpm", bpm: 120 });
    expect(p).toContain("https://www.instagram.com/reel/Cx1/");
    expect(p).toContain("화면 녹화");
    expect(p).toContain("컷 속도: 빠르게");
    expect(p).toContain("120 BPM");
    expect(p).toContain("초 단위 타임라인");
  });
  it("유튜브 링크는 Gemini 요청에 영상 주소로 실린다", async () => {
    let body: { contents: { parts: Record<string, { file_uri?: string }>[] }[] } | undefined;
    const g = new GeminiClient("k", "m", { fallbackModels: [], fetchImpl: (async (_u: string, i: RequestInit) => { body = JSON.parse(String(i.body)); return okJson({ candidates: [{ content: { parts: [{ text: JSON.stringify({ pace: "빠름", hook: "결과부터", textStyle: "", mood: "", palette: [], sound: "", structure: "", bpm: 0, cutOnBeat: false, captionStyle: "pop", captionPos: "middle", transitions: ["cut"], sections: [], keep: [] }) }] } }] }); }) as unknown as typeof fetch });
    const r = await analyzeStyleAI(g, { videoUrl: "https://www.youtube.com/watch?v=abcDEF12345", frames: [], mood: [], links: [] });
    expect(body!.contents[0]!.parts[0]!.file_data!.file_uri).toBe("https://www.youtube.com/watch?v=abcDEF12345");
    expect(r.source).toBe("ai");
  });
});

import { reelShortcode, safeVideoUrl, readReelItem } from "../src/content/reel-link.js";
describe("인스타 릴스 링크 (Apify)", () => {
  it("릴스·게시물 링크에서 짧은 코드를 꺼낸다", () => {
    expect(reelShortcode("https://www.instagram.com/reel/DdEsW1ItqpI/?igsh=abc")).toBe("DdEsW1ItqpI");
    expect(reelShortcode("https://instagram.com/someone/reel/DdEsW1ItqpI")).toBe("DdEsW1ItqpI");
    expect(reelShortcode("https://www.instagram.com/p/AbCdEfG1/")).toBe("AbCdEfG1");
    expect(reelShortcode("https://www.instagram.com/natgeo/")).toBeUndefined();
    expect(reelShortcode("https://evil.com/reel/AbCdEfG1")).toBeUndefined();
  });
  it("영상 주소는 인스타·페북 CDN과 Apify만 받는다", () => {
    expect(safeVideoUrl("https://scontent.cdninstagram.com/v/a.mp4")).toBeTruthy();
    expect(safeVideoUrl("https://video.fbcdn.net/a.mp4")).toBeTruthy();
    expect(safeVideoUrl("http://scontent.cdninstagram.com/a.mp4")).toBeUndefined();
    expect(safeVideoUrl("https://169.254.169.254/latest")).toBeUndefined();
    expect(safeVideoUrl("https://cdninstagram.com.evil.io/a.mp4")).toBeUndefined();
  });
  it("Apify 결과에서 영상 주소와 조회수·음악을 꺼낸다", () => {
    const r = readReelItem({ videoUrl: "https://scontent.cdninstagram.com/v/a.mp4", videoPlayCount: 12000, likesCount: 300, videoDuration: 14.2, musicInfo: { song_name: "Song", artist_name: "Artist" }, caption: "c" });
    expect(r).toEqual({ videoUrl: "https://scontent.cdninstagram.com/v/a.mp4", meta: { caption: "c", views: 12000, likes: 300, comments: undefined, durationSec: 14.2, music: "Song - Artist", owner: undefined } });
    expect(readReelItem({ videoUrl: "https://evil.com/a.mp4" }).videoUrl).toBeUndefined();
  });
});
