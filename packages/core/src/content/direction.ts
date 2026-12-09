/**
 * AI 편집 연출: 자막 모양·위치, 배경, 장면 전환, 확대(줌)를 트렌드 형식과 장면 역할에 맞춰 정한다.
 * 정한 연출은 ffmpeg 한 번으로 그대로 적용한다 (buildFfmpegJob).
 *
 * 기준
 * - 첫 장면(훅)은 컷 없이 바로 시작 + 천천히 확대 + 큰 자막 → 첫 1~2초에 멈추게.
 * - 전환은 대부분 '컷'. 화려한 전환을 남발하면 촌스러워 보인다 → 장면이 바뀌는 지점(전/후, 결과)에만 1~2번.
 * - 세로 영상이 아닌 클립은 위아래 검은 여백 대신 같은 영상을 흐리게 깔아 꽉 채운다.
 * - 자막에서 핵심 단어 하나만 강조색으로.
 *
 * Node 전용 API를 쓰지 않는다.
 */
import type { LLMClient } from "../llm/index.js";
import { extractJson } from "../llm/index.js";
import type { AiResult, ContentBrief } from "./ai.js";

export type CaptionStyle = "box" | "pop" | "highlight" | "minimal";
export type CaptionPos = "top" | "middle" | "bottom";
export type Transition = "cut" | "fade" | "slideleft" | "slideup" | "zoomin" | "flash" | "circleopen";
export type Zoom = "none" | "in" | "out";
export type Background = "blur" | "black" | "white";

export const CAPTION_STYLES: Record<CaptionStyle, { label: string; desc: string }> = {
  box: { label: "반투명 상자", desc: "읽기 쉬운 기본형" },
  pop: { label: "큰 글씨 톡", desc: "굵은 흰 글씨 + 테두리, 톡 튀어나오게" },
  highlight: { label: "핵심 단어 강조", desc: "흰 글씨에 핵심 단어만 강조색" },
  minimal: { label: "작고 깔끔하게", desc: "브이로그·감성형" },
};

export const TRANSITIONS: Record<Transition, { label: string; xfade?: string }> = {
  cut: { label: "컷" },
  fade: { label: "부드럽게", xfade: "fade" },
  slideleft: { label: "옆으로 밀기", xfade: "slideleft" },
  slideup: { label: "위로 밀기", xfade: "slideup" },
  zoomin: { label: "확대하며", xfade: "zoomin" },
  flash: { label: "번쩍", xfade: "fadewhite" },
  circleopen: { label: "원으로 열기", xfade: "circleopen" },
};

export const ZOOMS: Record<Zoom, string> = { none: "그대로", in: "천천히 확대", out: "천천히 축소" };
export const BACKGROUNDS: Record<Background, string> = { blur: "흐린 같은 화면", black: "검은 배경", white: "흰 배경" };
export const CAPTION_POS: Record<CaptionPos, string> = { top: "위", middle: "가운데", bottom: "아래" };

/** 전환 길이(초) */
export const TRANSITION_SEC = 0.35;

export interface SceneDirection {
  /** 이 장면으로 들어올 때의 전환 (첫 장면은 무시) */
  transition: Transition;
  zoom: Zoom;
  /** 자막에서 강조할 단어 (자막에 있는 말만) */
  emphasis: string;
}

export interface EditDirection {
  captionStyle: CaptionStyle;
  captionPos: CaptionPos;
  background: Background;
  /** 강조색 #RRGGBB */
  accent: string;
  scenes: SceneDirection[];
  /** 왜 이렇게 정했는지 한두 줄 */
  why: string;
  source: "ai" | "rules" | "user";
}

export interface DirectionScene {
  role: "hook" | "context" | "demo" | "result" | "cta";
  onScreenText: string;
  durationSec: number;
  what?: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** 트렌드 형식별 기본 연출 (AI가 없거나 실패할 때) */
const FORMAT_DEFAULTS: Record<string, Partial<Pick<EditDirection, "captionStyle" | "captionPos" | "accent">> & { mid: Transition; key: Transition }> = {
  pov: { captionStyle: "pop", captionPos: "top", mid: "cut", key: "flash" },
  list3: { captionStyle: "highlight", captionPos: "top", mid: "slideleft", key: "slideleft" },
  beforeafter: { captionStyle: "pop", captionPos: "middle", mid: "cut", key: "flash" },
  dayinlife: { captionStyle: "minimal", captionPos: "bottom", mid: "fade", key: "fade" },
  textreel: { captionStyle: "box", captionPos: "middle", mid: "fade", key: "fade" },
  howto: { captionStyle: "highlight", captionPos: "bottom", mid: "cut", key: "slideup" },
  asmr: { captionStyle: "minimal", captionPos: "bottom", mid: "fade", key: "fade" },
  honest: { captionStyle: "box", captionPos: "bottom", mid: "cut", key: "zoomin" },
};

/** 자막에서 강조할 단어: 숫자·제품명이 있으면 그것, 없으면 가장 긴 단어 */
export function pickEmphasis(text: string, product = ""): string {
  const words = text.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => [...w].length >= 2);
  if (!words.length) return "";
  const p = product.trim();
  const prod = p ? words.find((w) => w.includes(p) || p.includes(w)) : undefined;
  return prod ?? words.find((w) => /\d/.test(w)) ?? [...words].sort((a, b) => [...b].length - [...a].length)[0]!;
}

export function fallbackDirection(scenes: DirectionScene[], formatId?: string, product = "", accent = "#FFE45C", hints: { captionStyle?: string; captionPos?: string; transitions?: string[] } = {}): EditDirection {
  const base = (formatId && FORMAT_DEFAULTS[formatId]) || { captionStyle: "pop" as CaptionStyle, captionPos: "bottom" as CaptionPos, mid: "cut" as Transition, key: "flash" as Transition };
  // 참고 영상에서 확인한 값이 있으면 형식 기본값보다 먼저
  const seen = (hints.transitions ?? []).filter((t): t is Transition => t in TRANSITIONS);
  const fancy = seen.find((t) => t !== "cut");
  const d = {
    ...base,
    captionStyle: hints.captionStyle && hints.captionStyle in CAPTION_STYLES ? (hints.captionStyle as CaptionStyle) : base.captionStyle,
    captionPos: hints.captionPos && hints.captionPos in CAPTION_POS ? (hints.captionPos as CaptionPos) : base.captionPos,
    ...(seen.length ? { mid: (seen.includes("cut") ? "cut" : seen[0]!) as Transition, key: (fancy ?? "cut") as Transition } : {}),
  };
  const out: SceneDirection[] = scenes.map((s, i) => {
    // 결과·마무리로 넘어가는 지점에만 눈에 띄는 전환
    const transition: Transition = i === 0 ? "cut" : s.role === "result" || s.role === "cta" ? d.key : d.mid;
    const zoom: Zoom = s.role === "hook" ? "in" : s.role === "result" ? "in" : s.role === "cta" ? "out" : "none";
    return { transition, zoom, emphasis: pickEmphasis(s.onScreenText, product) };
  });
  return {
    captionStyle: d.captionStyle ?? "pop",
    captionPos: d.captionPos ?? "bottom",
    background: "blur",
    accent: HEX.test(accent) ? accent : "#FFE45C",
    scenes: out,
    why: "형식과 장면 역할에 맞춘 기본 연출이에요. 첫 장면은 확대로 시선을 잡고, 결과 장면에서만 눈에 띄는 전환을 써요.",
    source: "rules",
  };
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    captionStyle: { type: "string", enum: Object.keys(CAPTION_STYLES) },
    captionPos: { type: "string", enum: Object.keys(CAPTION_POS) },
    background: { type: "string", enum: Object.keys(BACKGROUNDS) },
    accent: { type: "string" },
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { transition: { type: "string", enum: Object.keys(TRANSITIONS) }, zoom: { type: "string", enum: Object.keys(ZOOMS) }, emphasis: { type: "string" } },
        required: ["transition", "zoom", "emphasis"],
      },
    },
    why: { type: "string" },
  },
  required: ["captionStyle", "captionPos", "background", "accent", "scenes", "why"],
} as const;

export interface DirectionContext {
  /** 고른 트렌드 형식 */
  format?: { id: string; name: string; textStyle: string; structure: string };
  /** 참고 릴스에서 읽은 것 (영상 분석 담당 AI가 정리) */
  analysis?: { pace?: string; textStyle?: string; mood?: string; color?: string; captionStyle?: string; captionPos?: string; transitions?: string[]; bpm?: number; cutOnBeat?: boolean; keep?: string[] };
  /** X에서 고른 말투 */
  tone?: string[];
}

export function buildDirectionPrompt(brief: ContentBrief, scenes: DirectionScene[], ctx: DirectionContext): { system: string; user: string } {
  const system = [
    "당신은 대학생 서포터즈 인스타 릴스의 편집 감독입니다. 장면마다 편집 연출을 정합니다. JSON으로만 답합니다.",
    `scenes는 정확히 ${scenes.length}개 (장면 순서대로).`,
    "- transition: 이 장면으로 들어올 때의 전환. 첫 장면은 cut. 대부분 cut, 분위기·장면이 크게 바뀌는 지점(전→후, 결과 공개, 마무리)에만 다른 전환을 1~2번. 같은 화려한 전환을 반복하지 마세요.",
    "  cut=바로 컷, fade=부드럽게(감성·브이로그), slideleft/slideup=목록·단계 넘기기, zoomin=집중, flash=반전·공개 순간, circleopen=마무리 공개.",
    "- zoom: 첫 장면(훅)은 in으로 시선을 잡으세요. 정적인 화면(제품 클로즈업, 결과)은 in, 마무리는 out, 움직임이 많은 장면은 none.",
    "- emphasis: 그 장면 화면 자막 안에 실제로 있는 단어 하나 (강조색으로 표시). 자막이 없으면 빈 문자열.",
    "- captionStyle: box(읽기 쉬움)/pop(큰 글씨, 빠른 형식)/highlight(정보·목록)/minimal(감성·브이로그). 참고 릴스의 자막 스타일이 있으면 그것에 맞추세요.",
    "- captionPos: 얼굴·제품을 가리지 않는 위치. 셀카·인물 위주면 top이나 bottom, 글자 중심이면 middle.",
    "- background: 세로가 아닌 클립을 채울 배경. 보통 blur.",
    "- accent: 강조색 #RRGGBB. 참고 자료의 대표 색이 있으면 그 계열, 아니면 노랑 #FFE45C.",
    "- 참고릴스에 captionStyle·captionPos·transitions가 있으면 다른 AI가 영상을 직접 보고 확인한 값입니다. 그대로 따르고, 전환은 그 목록 안에서만 고르세요. keep의 편집 요소도 반영하세요.",
    "- cutOnBeat가 true면 장면 길이가 박자에 맞춰져 있습니다. 전환은 cut 위주로 짧게, 강한 박(결과·공개)에만 flash나 zoomin.",
    "- why: 왜 이렇게 정했는지 한두 문장 (한국어, ~요체).",
  ].join("\n");
  const user = JSON.stringify(
    {
      콘텐츠: brief.title,
      제품또는주제: brief.product,
      트렌드형식: ctx.format ? { 이름: ctx.format.name, 자막방식: ctx.format.textStyle, 흐름: ctx.format.structure } : undefined,
      참고릴스: ctx.analysis,
      말투: ctx.tone?.length ? ctx.tone : undefined,
      장면: scenes.map((s, i) => ({ 번호: i + 1, 역할: s.role, 길이초: s.durationSec, 화면자막: s.onScreenText, 찍는것: s.what })),
    },
    null,
    1,
  );
  return { system, user };
}

export function normalizeDirection(raw: unknown, scenes: DirectionScene[], fallback: EditDirection): EditDirection | undefined {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.scenes)) return undefined;
  const pick = <T extends string>(v: unknown, allowed: Record<T, unknown>, d: T): T => (typeof v === "string" && v in allowed ? (v as T) : d);
  const list = (o.scenes as Record<string, unknown>[]).slice(0, scenes.length);
  const out: SceneDirection[] = scenes.map((s, i) => {
    const r = list[i] ?? {};
    const emphasis = typeof r.emphasis === "string" && r.emphasis.trim() && s.onScreenText.includes(r.emphasis.trim()) ? r.emphasis.trim() : fallback.scenes[i]?.emphasis ?? "";
    return {
      transition: i === 0 ? "cut" : pick(r.transition, TRANSITIONS, fallback.scenes[i]?.transition ?? "cut"),
      zoom: pick(r.zoom, ZOOMS, fallback.scenes[i]?.zoom ?? "none"),
      emphasis,
    };
  });
  // 화려한 전환이 너무 많으면(절반 넘게) 줄인다
  const fancy = out.filter((x, i) => i > 0 && x.transition !== "cut").length;
  if (fancy > Math.max(2, Math.ceil((out.length - 1) / 2))) {
    let kept = 0;
    out.forEach((x, i) => {
      if (i > 0 && x.transition !== "cut") {
        const role = scenes[i]!.role;
        if ((role === "result" || role === "cta") && kept < 2) kept++;
        else x.transition = "cut";
      }
    });
  }
  return {
    captionStyle: pick(o.captionStyle, CAPTION_STYLES, fallback.captionStyle),
    captionPos: pick(o.captionPos, CAPTION_POS, fallback.captionPos),
    background: pick(o.background, BACKGROUNDS, "blur"),
    accent: typeof o.accent === "string" && HEX.test(o.accent) ? o.accent : fallback.accent,
    scenes: out,
    why: typeof o.why === "string" ? o.why.trim().slice(0, 300) : "",
    source: "ai",
  };
}

export async function directionAI(llm: LLMClient, brief: ContentBrief, scenes: DirectionScene[], ctx: DirectionContext): Promise<AiResult<EditDirection>> {
  const fb = fallbackDirection(scenes, ctx.format?.id, brief.product, ctx.analysis?.color, ctx.analysis ?? {});
  const rules = (note: string, usage = { inputTokens: 0, outputTokens: 0 }): AiResult<EditDirection> => ({ value: fb, source: "rules", usage, tier: llm.tier, note });
  if (!scenes.length) return rules("장면이 없어요.");
  const { system, user } = buildDirectionPrompt(brief, scenes, ctx);
  let res;
  try {
    res = await llm.complete({ system, user, maxOutputTokens: 900, json: true, schema: SCHEMA as unknown as Record<string, unknown> });
  } catch {
    return rules("AI에 연결하지 못해 형식에 맞춘 기본 연출을 드렸어요.");
  }
  const usage = { inputTokens: res.inputTokens, outputTokens: res.outputTokens };
  let raw: unknown;
  try {
    raw = extractJson(res.text);
  } catch {
    raw = undefined;
  }
  const d = normalizeDirection(raw, scenes, fb);
  if (!d) return rules("AI 답이 연출 모양이 아니어서 기본 연출을 드렸어요.", usage);
  return { value: d, source: "ai", usage, tier: llm.tier };
}

/** 사람이 고친 연출을 정리 (잘못된 값은 기본값으로) */
export function sanitizeDirection(v: unknown, scenes: DirectionScene[]): EditDirection {
  const fb = fallbackDirection(scenes);
  const d = normalizeDirection(v, scenes, fb) ?? fb;
  // 사람이 고친 건 화려한 전환 수를 줄이지 않는다
  const o = (v ?? {}) as { scenes?: { transition?: string }[] };
  d.scenes.forEach((s, i) => {
    const t = o.scenes?.[i]?.transition;
    if (i > 0 && typeof t === "string" && t in TRANSITIONS) s.transition = t as Transition;
  });
  return { ...d, why: typeof (v as { why?: unknown })?.why === "string" ? String((v as { why: string }).why).slice(0, 300) : d.why, source: "user" };
}
