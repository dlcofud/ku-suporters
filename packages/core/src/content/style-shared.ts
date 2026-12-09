/**
 * 스타일 질문 · 박자 맞추기 (프롬프트 없음 — 브라우저에서도 쓴다).
 * AI 역할 나누기: 영상 분석은 Gemini, 기획·대본은 ChatGPT, 편집 연출은 Claude(또는 ChatGPT).
 */
import type { StyleAnswers } from "../planner/index.js";

export type AiRole = "analyze" | "plan" | "edit";
export const AI_ROLE_LABEL: Record<AiRole, string> = { analyze: "참고 영상 분석", plan: "기획·대본", edit: "편집 연출" };

export const STYLE_QUESTIONS = {
  pace: {
    q: "컷은 얼마나 빠르게 바뀌면 좋을까요?",
    options: [
      { id: "slow", label: "느긋하게", desc: "한 장면 2~3초, 감성·브이로그" },
      { id: "normal", label: "보통", desc: "1.5~2초, 대부분의 정보 릴스" },
      { id: "fast", label: "빠르게", desc: "박자마다 1초 안팎으로 끊기" },
      { id: "ai", label: "AI에게 맡기기", desc: "참고 영상·형식을 따라요" },
    ],
  },
  caption: {
    q: "화면 자막은 어떤 모양이 좋을까요?",
    options: [
      { id: "pop", label: "크고 굵게", desc: "눈에 확 띄는 큰 글씨" },
      { id: "highlight", label: "키워드 강조", desc: "중요한 단어만 색칠" },
      { id: "box", label: "배경 상자", desc: "어디서나 잘 읽힘" },
      { id: "minimal", label: "작고 깔끔하게", desc: "감성·브이로그" },
      { id: "ai", label: "AI에게 맡기기", desc: "참고 영상을 따라요" },
    ],
  },
  music: {
    q: "음악은 어떻게 넣을까요?",
    options: [
      { id: "instagram", label: "인스타 앱에서 고르기", desc: "게시 전에 인스타에서 유행 음악을 직접 넣어요" },
      { id: "bpm", label: "박자만 알려 주기", desc: "쓸 음악의 BPM을 적으면 컷을 박자에 맞춰요" },
      { id: "none", label: "음악 없음", desc: "원래 소리·내레이션만" },
    ],
  },
} as const;

/** 속도 답 → 한 장면 목표 길이(초) */
export const PACE_SEC: Record<Exclude<NonNullable<StyleAnswers["pace"]>, "ai">, number> = { slow: 2.5, normal: 1.8, fast: 1 };

/** 사용자가 고른 답 정리 (모르는 값은 버린다) */
export function cleanAnswers(v: unknown): StyleAnswers {
  const o = (v ?? {}) as Record<string, unknown>;
  const pick = <T extends string>(x: unknown, ok: readonly T[]): T | undefined => (ok.includes(x as T) ? (x as T) : undefined);
  const bpm = Number(o.bpm);
  const out: StyleAnswers = {
    pace: pick(o.pace, ["slow", "normal", "fast", "ai"] as const),
    caption: pick(o.caption, ["box", "pop", "highlight", "minimal", "ai"] as const),
    music: pick(o.music, ["instagram", "bpm", "none"] as const),
    bpm: Number.isFinite(bpm) && bpm >= 50 && bpm <= 200 ? Math.round(bpm) : undefined,
  };
  if (out.music !== "bpm") delete out.bpm;
  for (const k of Object.keys(out) as (keyof StyleAnswers)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/**
 * 장면 길이를 박자에 맞춘다: 장면마다 박자(60/bpm초)의 배수로 반올림(최소 1박),
 * 합이 목표 길이에서 1박 넘게 벗어나면 가장 긴 장면에서 박 단위로 더하고 뺀다.
 * 첫 장면(훅)은 3초를 넘기지 않는다.
 */
export function snapToBeats(durations: number[], bpm: number, targetSec?: number): number[] {
  if (!durations.length || !(bpm >= 50 && bpm <= 200)) return durations;
  let beat = 60 / bpm;
  // 너무 빠른 곡은 2박을 한 단위로 (0.4초 미만 컷은 눈이 못 따라간다)
  while (beat < 0.4) beat *= 2;
  const target = targetSec ?? durations.reduce((s, x) => s + x, 0);
  const beats = durations.map((d) => Math.max(1, Math.round(d / beat)));
  const maxHook = Math.max(1, Math.floor(3 / beat));
  if (beats[0]! > maxHook) beats[0] = maxHook;
  const want = Math.max(beats.length, Math.round(target / beat));
  let diff = want - beats.reduce((s, x) => s + x, 0);
  for (let guard = 0; diff !== 0 && guard < 500; guard++) {
    // 훅이 아닌 장면 중 가장 긴(줄일 때)/짧은(늘릴 때) 장면을 고친다
    const idx = beats.map((b, i) => [b, i] as const).filter(([, i]) => i > 0 || beats.length === 1);
    const [, i] = diff > 0 ? idx.reduce((a, b) => (b[0] < a[0] ? b : a)) : idx.reduce((a, b) => (b[0] > a[0] ? b : a));
    if (diff < 0 && beats[i]! <= 1) break;
    beats[i]! += diff > 0 ? 1 : -1;
    diff += diff > 0 ? -1 : 1;
  }
  return beats.map((b) => Math.round(b * beat * 100) / 100);
}
