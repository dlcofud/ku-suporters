import { describe, expect, it } from "vitest";
import { apply } from "../src/index.js";

describe("글자 수 세는 방식", () => {
  const t = "안녕 AI\n좋아";
  it("공백 포함 · 제외 · 바이트", () => {
    expect(apply.countText(t, "chars")).toBe(8);
    expect(apply.countText(t, "no-space")).toBe(6);
    expect(apply.countText(t, "bytes2")).toBe(2 * 2 + 1 + 2 + 2 + 2 * 2);
    expect(apply.countText(t, "bytes3")).toBe(3 * 2 + 1 + 2 + 1 + 3 * 2);
  });
  it("힌트 찾기", () => {
    expect(apply.detectCountMode("지원동기 (공백 제외 500자)")).toBe("no-space");
    expect(apply.detectCountMode("최대 1000byte")).toBe("bytes2");
    expect(apply.detectCountMode("공백 포함 300자")).toBe("chars");
    expect(apply.detectCountMode("300자")).toBeUndefined();
  });
  it("바이트 제한에 맞춰 문장 끝에서 자르기", () => {
    const s = "저는 콘텐츠를 만들었습니다. 팔로워가 늘었습니다. 앞으로도 하겠습니다.";
    const c = apply.clampByMode(s, 40, "bytes2");
    expect(apply.countText(c, "bytes2")).toBeLessThanOrEqual(40);
    expect(c.endsWith("다.")).toBe(true);
    expect(apply.clampToLimit(s, 40, "bytes2")).toBe(c);
    expect(apply.charBudget(1000, "bytes2")).toBe(500);
  });
});

describe("구글폼 읽기", () => {
  const data = [null, [null, [
    [1, "이름", null, 0, [[11, null, 1]]],
    [2, "지원 동기를 작성해 주세요", "공백 포함 500자 이내", 1, [[12, null, 1, null, [[6, 202, ["500"]]]]]],
    [3, "활동 가능한 요일", null, 4, [[13, [["월"], ["화"], ["수"]], 0]]],
    [4, "섹션 안내", null, 8],
    [5, "만들고 싶은 콘텐츠 (300자)", null, 0, [[14, null, 0]]],
    [6, "인스타 계정", null, 0, [[15, null, 0]]],
  ], null, null, null, null, null, null, "갤럭시 서포터즈 지원서"], null, "form"];
  const html = `<html><script>var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(data)};</script></html>`;
  it("장문·글자 수 있는 단답은 서술형, 나머지는 직접 채울 항목, 개인정보는 뺀다", () => {
    const f = apply.parseGoogleForm(html)!;
    expect(f.title).toBe("갤럭시 서포터즈 지원서");
    expect(f.questions).toEqual([
      { text: "지원 동기를 작성해 주세요 — 공백 포함 500자 이내", charLimit: 500 },
      { text: "만들고 싶은 콘텐츠 (300자)", charLimit: 300 },
    ]);
    expect(f.fields.map((x) => x.title)).toEqual(["활동 가능한 요일", "인스타 계정"]);
    expect(f.fields[0]!.detail).toContain("월, 화, 수");
    expect(f.countHint).toBe("chars");
  });
  it("폼이 아니면 undefined", () => {
    expect(apply.parseGoogleForm("<html>hi</html>")).toBeUndefined();
  });
});
