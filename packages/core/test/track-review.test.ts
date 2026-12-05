import { describe, expect, it } from "vitest";
import { checkTarget, deviceOf, withUtm } from "../src/track/index.js";
import { normalizeReview, reviewDraft } from "../src/content/review.js";
import { isPhotoLike, postChecks } from "../src/content/feed-shared.js";

describe("추적 링크", () => {
  it("주소를 정리하고 위험한 주소는 막는다", () => {
    expect(checkTarget("example.com/a")).toEqual({ ok: true, url: "https://example.com/a" });
    expect(checkTarget("").ok).toBe(false);
    expect(checkTarget("javascript:alert(1)").ok).toBe(false);
    expect(checkTarget("https://my.app/r/abc", "my.app").ok).toBe(false);
  });
  it("UTM은 붙이되 이미 있는 값은 덮지 않는다", () => {
    const u = new URL(withUtm("https://a.com/?utm_source=keep", { placement: "story", content: "reel1" }));
    expect(u.searchParams.get("utm_source")).toBe("keep");
    expect(u.searchParams.get("utm_medium")).toBe("story");
    expect(u.searchParams.get("utm_content")).toBe("reel1");
  });
  it("미리보기 봇은 클릭으로 세지 않는다", () => {
    expect(deviceOf("facebookexternalhit/1.1")).toBe("bot");
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("mobile");
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0)")).toBe("desktop");
  });
});

describe("캐러셀", () => {
  it("사진형 검사를 캐러셀에도 적용한다", () => {
    expect(isPhotoLike("carousel")).toBe(true);
    const c = postChecks({ mode: "carousel", headline: "가".repeat(40), sub: "", body: "", caption: "짧게\n둘\n셋" });
    expect(c.some((x) => x.includes("사진 위 문구"))).toBe(true);
  });
});

describe("따로 검토", () => {
  it("수준별로 정렬하고 모르는 수준은 '고치면 더 좋음'으로", () => {
    const r = normalizeReview({ issues: [{ level: "idea", text: "a" }, { level: "error", where: "1장", text: "b" }, { level: "???", text: "c" }, { level: "doubt", text: "" }] });
    expect(r.map((x) => x.level)).toEqual(["error", "idea", "idea"]);
    expect(normalizeReview(null)).toEqual([]);
  });
  it("검토가 실패해도 만들기를 막지 않는다", async () => {
    const bad = { complete: async () => { throw new Error("down"); } } as never;
    const r = await reviewDraft(bad, { kind: "x", draft: "y", materials: "", requirements: [] });
    expect(r).toMatchObject({ issues: [], ok: false });
  });
});
