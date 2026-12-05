/**
 * 만들기와 검토 나누기: AI가 만든 글을 다른 역할의 AI가 따로 검토한다.
 * (참고: Roky Studio "AI를 더 똑똑하게 쓰는 방법 10가지" — 만드는 AI와 검토하는 AI를 나누고,
 *  확인된 오류 / 의심 / 선택 개선을 섞지 않으며, 요구사항·사실·논리·쓰임·일관성을 따로 본다)
 *
 * 검토는 고치지 않고 짚기만 한다. 최종 판단은 사람이 한다.
 */
import type { LLMClient } from "../llm/index.js";
import type { AiUsage } from "./ai.js";
import { extractJson } from "../llm/index.js";

export type ReviewLevel = "error" | "doubt" | "idea";
export const REVIEW_LEVEL_LABEL: Record<ReviewLevel, string> = { error: "확인된 문제", doubt: "확인 필요", idea: "고치면 더 좋음" };

export interface ReviewIssue {
  level: ReviewLevel;
  /** 어느 부분 (예: 3번째 장, 제목, 캡션 첫 줄) */
  where: string;
  text: string;
}

export interface ReviewInput {
  /** 무엇을 검토하나 (예: 네이버 블로그 원고) */
  kind: string;
  draft: string;
  /** 사용자가 준 재료 (경험·메모·미션 가이드). 여기에 없는 사실·숫자는 '확인 필요' */
  materials: string;
  /** 지켜야 할 조건 */
  requirements: string[];
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    issues: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { level: { type: "string", enum: ["error", "doubt", "idea"] }, where: { type: "string" }, text: { type: "string" } },
        required: ["level", "where", "text"],
      },
    },
  },
  required: ["issues"],
} as const;

export function buildReviewPrompt(r: ReviewInput): { system: string; user: string } {
  const system = [
    `당신은 ${r.kind}을(를) 만든 사람과 다른, 독립된 검토자입니다. 고쳐 쓰지 말고 문제만 짚습니다. JSON으로만 답합니다.`,
    "다섯 가지를 따로 봅니다:",
    "1) 요구사항: 주어진 조건을 지켰는가",
    "2) 사실: 재료에 없는 사실·숫자·경험·후기를 지어냈는가 (재료에 없으면 반드시 짚기)",
    "3) 논리: 앞뒤가 맞는가, 과장·단정이 있는가",
    "4) 쓰임: 실제로 올렸을 때 읽히는가 (첫 줄, 길이, AI 티 나는 표현, 광고 같은 말투)",
    "5) 일관성: 말투·용어·표기가 처음부터 끝까지 같은가",
    "level: error=조건 위반이나 재료에 없는 사실처럼 확실한 문제, doubt=확인이 필요한 것, idea=고치면 좋은 선택 사항. 셋을 섞지 마세요.",
    "where는 짧게(예: 제목, 2번째 문단, 캡션 첫 줄), text는 무엇이 왜 문제인지 한 문장(~요체).",
    "문제가 없으면 issues는 빈 배열. 최대 6개, 중요한 것부터.",
  ].join("\n");
  const user = JSON.stringify({ 조건: r.requirements, 재료: r.materials || "(없음)", 검토할글: r.draft }, null, 1);
  return { system, user };
}

export function normalizeReview(raw: unknown): ReviewIssue[] {
  const o = (raw ?? {}) as { issues?: unknown };
  const order: Record<ReviewLevel, number> = { error: 0, doubt: 1, idea: 2 };
  return (Array.isArray(o.issues) ? o.issues : [])
    .map((x: Record<string, unknown>) => ({
      level: (["error", "doubt", "idea"].includes(String(x?.level)) ? x.level : "idea") as ReviewLevel,
      where: typeof x?.where === "string" ? x.where.trim().slice(0, 40) : "",
      text: typeof x?.text === "string" ? x.text.trim().slice(0, 200) : "",
    }))
    .filter((x) => x.text)
    .sort((a, b) => order[a.level] - order[b.level])
    .slice(0, 6);
}

/** 검토 한 번. 실패하면 빈 목록 (검토 실패가 만들기를 막지 않게) */
export async function reviewDraft(llm: LLMClient, r: ReviewInput): Promise<{ issues: ReviewIssue[]; usage: AiUsage; ok: boolean }> {
  const { system, user } = buildReviewPrompt(r);
  try {
    const res = await llm.complete({ system, user, maxOutputTokens: 800, json: true, schema: SCHEMA as unknown as Record<string, unknown> });
    let raw: unknown;
    try {
      raw = extractJson(res.text);
    } catch {
      raw = undefined;
    }
    return { issues: normalizeReview(raw), usage: { inputTokens: res.inputTokens, outputTokens: res.outputTokens }, ok: raw !== undefined };
  } catch {
    return { issues: [], usage: { inputTokens: 0, outputTokens: 0 }, ok: false };
  }
}
