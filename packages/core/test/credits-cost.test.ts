import { describe, expect, it } from "vitest";
import { worstCostPerCreditKRW, minRevenuePerCreditKRW, taskOverrunKRW, xFetchCostKRW, MODEL_PRICE_USD } from "../src/credits/cost.js";
import { CREDIT_POLICY } from "../src/credits/index.js";

describe("원가: 크레딧이 토큰보다 비싸게 팔리는지 (적자 방지)", () => {
  const revenue = minRevenuePerCreditKRW();
  it.each(Object.keys(MODEL_PRICE_USD))("%s: 크레딧 1개 매출이 최악 원가의 5배 이상", (m) => {
    const cost = worstCostPerCreditKRW(m);
    expect(revenue / cost).toBeGreaterThan(5);
  });
  it("사진을 많이 넣어 예약 최대치를 넘는 큰 작업도 적자가 아니다 (기본 모델 · 대체 모델)", () => {
    // 블로그 원고: 사진 8장 + 긴 출력
    for (const m of ["gemini-flash-lite", "gemini-flash"] as const) {
      const r = taskOverrunKRW(m, "content_draft", { input: 8 * 1300 + 3000, output: 4000 });
      expect(r.revenue).toBeGreaterThan(r.cost);
    }
    // 릴스 기획: 참고 사진 10장 + 무드·피사체 사진 8장
    const r = taskOverrunKRW("gemini-flash", "reels_plan", { input: 18 * 1300 + 4000, output: 3000 });
    expect(r.revenue).toBeGreaterThan(r.cost);
  });
  it("가입 보너스로 주는 크레딧의 최악 원가가 한 명당 500원을 넘지 않는다", () => {
    expect(CREDIT_POLICY.signupBonus * worstCostPerCreditKRW("gemini-flash")).toBeLessThan(500);
  });
  it("X 검색 원가: 한 번 20개 = 150원, 하루 상한 10번이면 하루 1,500원 이하", () => {
    expect(xFetchCostKRW(20)).toBe(150);
    expect(xFetchCostKRW(20) * 10).toBeLessThanOrEqual(1500);
  });
});
