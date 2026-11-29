import { describe, expect, it } from "vitest";
import { trends } from "../src/index.js";
import type { LLMClient } from "../src/llm/index.js";

const label = (over: Partial<trends.ReelLabel> = {}): trends.ReelLabel => ({
  base: "pov", hookType: "pov_text", textPos: "top", name: "말없이 손만 POV", desc: "손만 나오는 1인칭", hook: "POV 자막", textStyle: "위쪽 큰 자막",
  structure: "상황 → 해결", beats: [0, 1, 2].map((i) => ({ shot: "pov_hands" as const, what: `장면 ${i}`, text: "" })), fit: "일상", example: "POV: 시험 기간", ...over,
});
const entry = (over: Partial<trends.ReelEntry> = {}): trends.ReelEntry => ({ id: "r1", status: "pending", keywords: [], cuts: [1, 2, 3], durationSec: 6, createdBy: "u", createdAt: "t", ...over });
const fake = (answer: unknown): LLMClient => ({ model: "fake", tier: "paid", vision: true, complete: async () => ({ text: JSON.stringify(answer), model: "fake", inputTokens: 1, outputTokens: 1 }) }) as unknown as LLMClient;

describe("릴스 형식 라이브러리", () => {
  it("컷이 많으면 짧은 이웃끼리 합쳐 12개 이하, 합은 그대로", () => {
    const cuts = Array.from({ length: 20 }, (_, i) => (i % 3) + 0.5);
    const g = trends.groupCuts(cuts);
    expect(g.length).toBe(12);
    expect(Math.round(g.reduce((s, x) => s + x, 0) * 10) / 10).toBe(Math.round(cuts.reduce((s, x) => s + x, 0) * 10) / 10);
  });

  it("라벨 정리: 장면 수를 컷 수에 맞추고 이상한 값은 기본값", () => {
    const l = trends.normalizeLabel({ ...label(), base: "zzz", hookType: "?", beats: [{ shot: "x", what: "a", text: "b" }, { shot: "wide", what: "c", text: "" }, { shot: "wide", what: "d", text: "" }] }, 4)!;
    expect(l.beats).toHaveLength(4);
    expect(l.base).toBe("new");
    expect(l.hookType).toBe("result_first");
    expect(l.beats[0]!.shot).toBe("medium");
    expect(trends.normalizeLabel({ name: "" }, 3)).toBeUndefined();
  });

  it("두 라벨이 핵심 3가지가 같으면 자동 통과", () => {
    const e = trends.finalizeReel(entry({ a: { ok: true, at: "t", label: label(), model: "m" }, b: { ok: true, at: "t", label: label({ name: "다른 이름" }), model: "m" } }));
    expect(e.status).toBe("approved");
    expect(e.via).toBe("auto");
    expect(e.final!.name).toBe("말없이 손만 POV");
  });

  it("다르면 판정 전엔 대기, 판정이 고르면 통과, AI 실패면 사람 확인", () => {
    const base = entry({ a: { ok: true, at: "t", label: label(), model: "m" }, b: { ok: true, at: "t", label: label({ textPos: "bottom" }), model: "m" } });
    expect(trends.finalizeReel(base).status).toBe("pending");
    const judged = trends.finalizeReel({ ...base, judge: { ok: true, at: "t", pick: "b", reason: "아래 자막", model: "m" } });
    expect(judged.via).toBe("ai-judge");
    expect(judged.final!.textPos).toBe("bottom");
    expect(trends.finalizeReel({ ...base, judge: { ok: false, error: "x", at: "t" } }).status).toBe("needs-human");
    expect(trends.labelDiff(label(), label({ textPos: "bottom" }))).toEqual(["자막 위치"]);
  });

  it("사람 검수: 고친 라벨로 승인, 거절", () => {
    const e = entry({ status: "needs-human", a: { ok: false, error: "x", at: "t" } });
    expect(trends.humanReview(e, "approve", label({ name: "고친 이름" }), "admin", "t2")).toMatchObject({ status: "approved", via: "human", reviewedBy: "admin" });
    expect(trends.humanReview(e, "reject", undefined, "admin", "t2").status).toBe("rejected");
    // 사람이 정한 건 자동 판정이 덮지 않는다
    const h = trends.humanReview(e, "reject", undefined, "admin", "t2");
    expect(trends.finalizeReel(h).status).toBe("rejected");
  });

  it("승인된 항목만 형식 카드가 되고 id는 lib_로 시작", () => {
    expect(trends.entryToFormat(entry())).toBeUndefined();
    const f = trends.entryToFormat(entry({ status: "approved", final: label() }))!;
    expect(f.id).toBe("lib_r1");
    expect(f.cuts).toEqual([1, 2, 3]);
    expect(f.beats).toHaveLength(3);
  });

  it("AI 라벨·판정 호출", async () => {
    const r = await trends.labelReelWithLLM(fake(label()), { cuts: [1, 2, 3], durationSec: 6, keywords: ["자취"] }, []);
    expect(r.label.name).toBe("말없이 손만 POV");
    const j = await trends.judgeReelWithLLM(fake({ pick: "b", reason: "이유" }), { cuts: [1, 2, 3], durationSec: 6, keywords: [] }, label(), label({ textPos: "bottom" }), []);
    expect(j.pick).toBe("b");
    await expect(trends.labelReelWithLLM(fake({ nope: 1 }), { cuts: [1, 2, 3], durationSec: 6, keywords: [] }, [])).rejects.toThrow();
  });

  it("프롬프트: 원문 복사 금지·컷 수 명시", () => {
    const p = trends.buildReelLabelPrompt({ cuts: [1, 2], durationSec: 3, keywords: ["a"] }, 2);
    expect(p.system).toContain("옮기지 않습니다");
    expect(p.system).toContain("2개");
  });
});
