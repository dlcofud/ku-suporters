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

/** 공개 유튜브(쇼츠 포함) 주소면 Gemini가 읽는 모양(watch?v=)으로, 아니면 undefined */
export function youtubeUrl(raw: string): string | undefined {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com") id = u.pathname.startsWith("/shorts/") ? (u.pathname.split("/")[2] ?? null) : u.searchParams.get("v");
  return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : undefined;
}

export function isInstagramUrl(raw: string): boolean {
  try {
    return /(^|\.)instagram\.com$/.test(new URL(raw.trim()).hostname);
  } catch {
    return false;
  }
}

/**
 * Gemini 앱에 붙여 넣을 참고 릴스 분석 프롬프트 (링크 + 고른 답).
 * 인스타 영상은 링크로 열리지 않아서, 화면 녹화를 함께 첨부하라고 안내한다.
 */
export function geminiReelPrompt(link: string, answers: StyleAnswers = {}): string {
  const pick = (k: keyof typeof STYLE_QUESTIONS) => STYLE_QUESTIONS[k].options.find((o) => o.id === answers[k])?.label;
  const wants = [pick("pace") && `컷 속도: ${pick("pace")}`, pick("caption") && `자막: ${pick("caption")}`, answers.music === "bpm" && answers.bpm ? `음악: ${answers.bpm} BPM` : pick("music") && `음악: ${pick("music")}`].filter(Boolean);
  return [
    `참고 릴스: ${link}`,
    "(인스타 링크는 열리지 않을 수 있어요. 이 릴스를 화면 녹화한 영상을 함께 첨부했어요. 영상을 기준으로 분석해 주세요.)",
    "",
    "첨부한 영상을 처음부터 끝까지 소리까지 보고, 이 릴스가 왜 끝까지 보게 만드는지 '편집 방식'만 분석해 줘. 내용을 베끼려는 게 아니라 형식을 배우려는 거야.",
    "",
    "1. 0~2초 훅: 화면·첫 자막·소리, 왜 손가락을 멈추게 하는지 한 줄",
    "2. 초 단위 타임라인 표: [시작~끝 초 | 화면 | 화면 글자 | 컷/전환 | 소리·음악 | 역할(훅/문제/과정/결과/마무리)]",
    "3. 리듬: 평균 컷 길이, 컷이 박자에 맞는지, 대략적인 BPM",
    "4. 자막: 위치(위·가운데·아래), 크기·굵기, 한 번에 나오는 글자 수, 말투, 강조 방식",
    "5. 계속 보게 하는 장치: 몇 초마다 무엇이 바뀌는지",
    "6. 친구에게 DM으로 보내고 싶게 만드는 지점",
    "7. 내가 따라 할 규칙 5개 (짧은 명령형)",
    "8. 이 릴스의 약점 2개",
    ...(wants.length ? ["", `참고로 나는 이렇게 만들고 싶어: ${wants.join(", ")}. 분석과 다르면 어떻게 바꾸면 좋을지도 알려 줘.`] : []),
    "",
    "모르는 건 추측하지 말고 '확인 못 함'이라고 써.",
  ].join("\n");
}
