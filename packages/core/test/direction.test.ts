import { describe, expect, it } from "vitest";
import { MockLLM } from "../src/llm/index.js";
import { fallbackDirection, directionAI, normalizeDirection, sanitizeDirection, pickEmphasis, timeline, buildAss, buildFfmpegJob, type EditPlan, type DirectionScene } from "../src/content/index.js";

const scenes: DirectionScene[] = [
  { role: "hook", onScreenText: "시험기간 필기 이렇게 해요", durationSec: 3 },
  { role: "demo", onScreenText: "PDF에 바로 필기", durationSec: 3 },
  { role: "demo", onScreenText: "분할 화면", durationSec: 3 },
  { role: "result", onScreenText: "정리 끝 10분 컷", durationSec: 3 },
];
const brief = { activityName: "갤럭시 서포터즈", format: "reels" as const, title: "필기 루틴", purpose: "", product: "갤탭" };
const plan = (d = fallbackDirection(scenes, "beforeafter")): EditPlan => ({ width: 1080, height: 1920, fps: 30, totalSec: 12, direction: d, segments: scenes.map((s, i) => ({ clipPath: `/c${i}.mp4`, start: 0, duration: 3, hasAudio: i !== 1, caption: s.onScreenText, sceneOrder: i })) });

describe("AI 편집 연출", () => {
  it("기본 연출: 훅은 확대, 결과 장면에만 눈에 띄는 전환, 첫 장면은 컷", () => {
    const d = fallbackDirection(scenes, "beforeafter");
    expect(d.scenes[0]!.zoom).toBe("in");
    expect(d.scenes[0]!.transition).toBe("cut");
    expect(d.scenes[3]!.transition).toBe("flash");
    expect(d.scenes[1]!.transition).toBe("cut");
    expect(d.background).toBe("blur");
  });
  it("강조 단어: 숫자 > 가장 긴 단어, 자막에 없는 단어는 버린다", () => {
    expect(pickEmphasis("정리 끝 10분 컷")).toBe("10분");
    const fb = fallbackDirection(scenes);
    const d = normalizeDirection({ captionStyle: "pop", captionPos: "top", background: "blur", accent: "#ff0000", why: "", scenes: scenes.map(() => ({ transition: "fade", zoom: "in", emphasis: "없는말" })) }, scenes, fb)!;
    expect(d.scenes[1]!.emphasis).toBe(fb.scenes[1]!.emphasis);
    expect(d.scenes[0]!.transition).toBe("cut");
  });
  it("AI가 화려한 전환을 남발하면 결과·마무리 장면만 남긴다", async () => {
    const raw = { captionStyle: "highlight", captionPos: "bottom", background: "blur", accent: "#00ff00", why: "정보형", scenes: scenes.map(() => ({ transition: "flash", zoom: "none", emphasis: "" })) };
    const r = await directionAI(new MockLLM(() => JSON.stringify(raw), "local"), brief, scenes, {});
    expect(r.source).toBe("ai");
    expect(r.value.scenes.map((s) => s.transition)).toEqual(["cut", "cut", "cut", "flash"]);
  });
  it("사람이 고친 전환은 그대로 둔다", () => {
    const d = sanitizeDirection({ ...fallbackDirection(scenes), scenes: scenes.map(() => ({ transition: "fade", zoom: "none", emphasis: "" })) }, scenes);
    expect(d.scenes.slice(1).every((s) => s.transition === "fade")).toBe(true);
    expect(d.source).toBe("user");
  });
  it("전환이 겹치는 만큼 전체 길이가 줄고 자막 시각도 맞춘다", () => {
    const p = plan();
    const t = timeline(p);
    expect(t.total).toBeCloseTo(12 - 0.35, 2);
    expect(t.starts[3]).toBeCloseTo(9 - 0.35, 2);
    const ass = buildAss(p, "Pretendard");
    expect(ass).toContain("\\fscx60"); // pop 등장 효과
    expect(ass).toContain("10분"); // 강조
    expect(ass).toMatch(/Style: Cap,Pretendard,88/);
  });
  it("ffmpeg: 흐린 배경·확대·전환(xfade+acrossfade)·NVENC 선택", () => {
    const job = buildFfmpegJob(plan(), { outPath: "/o.mp4", fontFile: "/f/Pretendard-Bold.otf", workDir: "/w", encoder: "h264_nvenc" });
    const fc = job.args[job.args.indexOf("-filter_complex") + 1]!;
    expect(fc).toContain("gblur");
    expect(fc).toContain("eval=frame");
    expect(fc).toContain("xfade=transition=fadewhite");
    expect(fc).toContain("acrossfade");
    expect(job.args).toContain("h264_nvenc");
    const plain = buildFfmpegJob({ ...plan(), direction: undefined }, { outPath: "/o.mp4", fontFile: "/f/P.otf", workDir: "/w" });
    expect(plain.args.join(" ")).toContain("concat=n=4");
    expect(plain.args).toContain("libx264");
  });
});
