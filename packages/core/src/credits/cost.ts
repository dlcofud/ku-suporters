/**
 * 원가 점검: 크레딧 1개를 팔아 받는 돈이 AI 토큰 원가보다 충분히 큰지 (적자 방지).
 *
 * 가격은 일부러 "비싸게" 잡는다 (2026-11 기준 공개 가격보다 높게, 환율도 높게).
 * 이 기준에서도 남으면 실제로는 더 많이 남는다. 모델이나 가격을 바꾸면 테스트(credits-cost.test.ts)가 알려 준다.
 */
import { CREDIT_POLICY, TASK_ESTIMATES, type TaskKind } from "./index.js";
import { PACKS, PLANS } from "../billing/index.js";

/** 1달러 = 원 (보수적으로 높게) */
export const KRW_PER_USD = 1_500;

/** 모델별 100만 토큰당 가격(달러, 입력·출력). 생각(thinking) 토큰은 출력으로 센다 */
export const MODEL_PRICE_USD: Record<string, { input: number; output: number }> = {
  // 기본: Gemini Flash-Lite 계열 (공개 가격 약 $0.1~0.5 / $0.4~2.5)
  "gemini-flash-lite": { input: 0.5, output: 2.5 },
  // 붐빌 때 대체: Gemini Flash 계열 (2026-12부터 오르는 가격까지 감안)
  "gemini-flash": { input: 2.0, output: 10.0 },
  // Claude를 쓸 때 (Sonnet급)
  claude: { input: 3.0, output: 15.0 },
};

/** 크레딧 1개가 쓸 수 있는 토큰의 최악 원가(원): 전부 입력이거나 전부 출력인 경우 중 비싼 쪽 */
export function worstCostPerCreditKRW(model: keyof typeof MODEL_PRICE_USD): number {
  const p = MODEL_PRICE_USD[model]!;
  const perWeightedToken = Math.max(p.input, p.output / CREDIT_POLICY.outputTokenWeight) / 1_000_000;
  return perWeightedToken * CREDIT_POLICY.tokensPerCredit * KRW_PER_USD;
}

/** 크레딧 1개로 받는 돈의 최저값(원): 가장 싼 묶음·구독 기준, 전부 다 쓴다고 가정 */
export function minRevenuePerCreditKRW(): number {
  const rates = [...PACKS.map((p) => p.price / p.credits), ...PLANS.map((p) => p.price / p.monthlyCredits)];
  return Math.min(...rates);
}

/**
 * 작업 하나의 최악 원가(원). 정산은 실제 사용량대로 하되 예약한 최대치(TASK_ESTIMATES.max)를 넘지 않으므로,
 * 사진을 많이 넣어 토큰이 최대치를 넘으면 그만큼은 우리가 낸다. 그 경우의 원가를 따로 잰다.
 */
export function taskOverrunKRW(model: keyof typeof MODEL_PRICE_USD, kind: TaskKind, tokens: { input: number; output: number }): { cost: number; charged: number; revenue: number } {
  const p = MODEL_PRICE_USD[model]!;
  const cost = ((tokens.input * p.input + tokens.output * p.output) / 1_000_000) * KRW_PER_USD;
  const weighted = tokens.input + tokens.output * CREDIT_POLICY.outputTokenWeight;
  const charged = Math.min(TASK_ESTIMATES[kind].max, Math.max(1, Math.ceil(weighted / CREDIT_POLICY.tokensPerCredit)));
  return { cost, charged, revenue: charged * minRevenuePerCreditKRW() };
}

/** X 검색 한 번(새로 불러올 때)의 원가(원). 글 1개 읽기 $0.005 */
export const X_POST_READ_USD = 0.005;
export const xFetchCostKRW = (posts: number) => posts * X_POST_READ_USD * KRW_PER_USD;
