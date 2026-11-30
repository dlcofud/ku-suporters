/**
 * 피드 게시물: 카드뉴스(여러 장 이미지) · 사진 게시물(내 사진 + 캡션).
 *
 * 조사해서 정한 기준 (2026)
 * - 크기: 1080×1350(4:5). 인스타 앱은 3:4도 받지만, 자동 게시 API는 4:5~1.91:1 이미지만 받는다.
 * - 장수: 앱은 20장까지지만 자동 게시 API(캐러셀)는 10장까지 → 최대 10장.
 *   저장률·완독률이 함께 높은 구간은 8~10장이라는 분석이 많다. 기본 7장.
 * - 첫 장: 15자 안팎, 답을 주지 않고 궁금하게(열린 고리). 넘기지 않은 사람에게 2번째 장이 다시 노출되므로 2번째 장도 훅.
 * - 가운데 장: 한 장에 메시지 하나.
 * - 마지막 장: 요약·체크리스트로 저장할 이유 → 행동(저장·공유·팔로우).
 * - 캡션: 해시태그를 많이 채우기보다, 사람들이 검색할 만한 문장을 캡션에 자연스럽게 넣는다.
 *
 * 원칙: 사용자가 준 내용·경험만 재료로 쓴다. 지어낸 숫자가 보이면 AI 결과를 쓰지 않는다.
 * Node 전용 API를 쓰지 않는다.
 */
import type { LLMClient, LLMImage } from "../llm/index.js";
import { extractJson } from "../llm/index.js";
import type { ContentBrief, AiResult } from "./ai.js";
import { inventedNumbers } from "./ai.js";

export const FEED_W = 1080;
export const FEED_H = 1350;
/** 자동 게시(캐러셀) 최대 장수 */
export const CAROUSEL_MAX = 10;
export const CARD_MIN = 3;
export const COVER_MAX = 20;
export const TITLE_MAX = 30;
export const BODY_MAX = 110;

/* ------------------------------------------------------------------ */
/* 카드뉴스                                                             */
/* ------------------------------------------------------------------ */

export type CardType = "info" | "steps" | "compare" | "story" | "checklist";
export type SlideRole = "cover" | "hook2" | "point" | "summary" | "cta";

export interface CardTypeInfo {
  id: CardType;
  name: string;
  desc: string;
  /** 가운데 장을 어떻게 채우는지 (AI 지시) */
  middle: string;
  example: string;
}

export const CARD_TYPES: CardTypeInfo[] = [
  { id: "info", name: "정보 정리형", desc: "알아 두면 좋은 것을 한 장에 하나씩", middle: "한 장에 팁·정보 하나. 제목은 그 팁의 결론, 본문은 이유나 방법 한두 문장.", example: "시험 기간에 쓰기 좋은 기능 5가지" },
  { id: "steps", name: "따라 하기형", desc: "순서대로 따라 하게 1 → 2 → 3", middle: "단계마다 한 장. 제목은 이 단계에서 할 일(번호는 그림에 STEP 1처럼 자동으로 붙으니 쓰지 마세요), 본문은 어떻게 하는지.", example: "처음 써 보는 사람을 위한 설정 순서" },
  { id: "compare", name: "비교형", desc: "전과 후, A와 B를 나란히", middle: "비교 기준마다 한 장. 제목은 기준, 본문은 '전: … / 후: …' 또는 'A: … / B: …'.", example: "쓰기 전 vs 쓴 후, 내 하루가 달라진 점" },
  { id: "story", name: "스토리형", desc: "내 경험을 장면처럼 이어서", middle: "시간 순서로 장면마다 한 장. 내 경험만으로, 감정과 바뀐 점이 드러나게.", example: "첫 서포터즈 미션을 하며 생긴 일" },
  { id: "checklist", name: "체크리스트형", desc: "저장해 두고 꺼내 보는 목록", middle: "묶음마다 한 장. 본문은 '✓ 항목' 2~3줄.", example: "여행 전 챙길 것 체크리스트" },
];

export interface CardSlide {
  role: SlideRole;
  title: string;
  body: string;
  /** 배경으로 쓸 내 사진 번호 (0부터). 없으면 색 배경 */
  photo?: number;
}

export interface CardTheme {
  id: string;
  name: string;
  bg: string;
  ink: string;
  accent: string;
  /** 본문 장 배경 (표지와 다르게) */
  bg2: string;
}

export const CARD_THEMES: CardTheme[] = [
  { id: "paper", name: "종이", bg: "#FFF8E7", bg2: "#FFFDF7", ink: "#1C2140", accent: "#FF6B4A" },
  { id: "navy", name: "네이비", bg: "#1C2140", bg2: "#F4F5FA", ink: "#1C2140", accent: "#FFE066" },
  { id: "mint", name: "민트", bg: "#D9F5EA", bg2: "#F3FBF8", ink: "#123C33", accent: "#0E9F6E" },
  { id: "pink", name: "핑크", bg: "#FFE3EC", bg2: "#FFF5F8", ink: "#3B1830", accent: "#E8457C" },
  { id: "mono", name: "흑백", bg: "#111111", bg2: "#FFFFFF", ink: "#111111", accent: "#111111" },
];

export interface CardDeck {
  type: CardType;
  themeId: string;
  slides: CardSlide[];
  caption: string;
}

export const themeOf = (id: string) => CARD_THEMES.find((t) => t.id === id) ?? CARD_THEMES[0]!;

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/[ \t]+/g, " ").slice(0, max) : "");
const ROLES: SlideRole[] = ["cover", "hook2", "point", "summary", "cta"];

/** 장 수에 맞춰 역할 순서를 정한다: 표지 → 2번째 훅 → 가운데 → 요약 → 행동 */
export function slideRoles(n: number): SlideRole[] {
  const k = Math.max(CARD_MIN, Math.min(CAROUSEL_MAX, Math.round(n)));
  if (k === 3) return ["cover", "point", "summary"];
  if (k === 4) return ["cover", "hook2", "point", "summary"];
  return ["cover", "hook2", ...Array<SlideRole>(k - 4).fill("point"), "summary", "cta"];
}

/** 만들기 전에 고칠 점 (자동 점검) */
export function cardChecks(deck: CardDeck): string[] {
  const out: string[] = [];
  const s = deck.slides;
  if (s.length > CAROUSEL_MAX) out.push(`자동 게시는 ${CAROUSEL_MAX}장까지예요. ${s.length - CAROUSEL_MAX}장을 줄여 주세요.`);
  if (s.length < CARD_MIN) out.push(`카드뉴스는 ${CARD_MIN}장 이상이 좋아요.`);
  const cover = s[0];
  if (cover && [...cover.title].length > COVER_MAX) out.push(`첫 장 문구가 ${[...cover.title].length}자예요. 피드에서 한눈에 읽히게 ${COVER_MAX}자 안으로 줄여 보세요.`);
  s.forEach((x, i) => {
    if (i > 0 && !x.title.trim()) out.push(`${i + 1}번째 장의 제목이 비었어요.`);
    if ([...x.body].length > BODY_MAX) out.push(`${i + 1}번째 장 본문이 길어요 (${[...x.body].length}자). 한 장에는 메시지 하나만.`);
  });
  if (s.length >= 4 && !s.some((x) => x.role === "summary")) out.push("마지막 쪽에 요약 장이 있으면 저장이 늘어요.");
  return out;
}

export function fallbackDeck(brief: ContentBrief, type: CardType, n: number, notes: string, themeId = "paper"): CardDeck {
  const roles = slideRoles(n);
  const lines = notes.split(/\n+|(?<=[.!?。])\s+/).map((l) => l.trim()).filter(Boolean);
  let li = 0;
  const t = CARD_TYPES.find((x) => x.id === type) ?? CARD_TYPES[0]!;
  const slides: CardSlide[] = roles.map((role, i) => {
    if (role === "cover") return { role, title: brief.title.slice(0, COVER_MAX), body: "" };
    if (role === "hook2") return { role, title: `${brief.product}, 이렇게 써 봤어요`, body: "넘겨서 끝까지 보면 정리돼요 →" };
    if (role === "summary") return { role, title: "한 장 요약", body: lines.slice(0, 3).map((l) => `✓ ${l.slice(0, 30)}`).join("\n") || "✓ [핵심 세 줄을 직접 적어 주세요]" };
    if (role === "cta") return { role, title: "저장해 두고 다시 보세요", body: "도움이 됐다면 친구에게도 공유해 주세요" };
    const line = lines[li++] ?? "";
    return { role, title: `${line.slice(0, 20) || "[이 장의 핵심 한 줄]"}`, body: line.length > 20 ? line.slice(20, 20 + BODY_MAX) : `[${t.name}: 이 장에 담을 내용을 직접 적어 주세요]` };
  });
  return { type, themeId, slides, caption: "" };
}

const DECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    slides: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { title: { type: "string" }, body: { type: "string" }, photo: { type: "integer" } },
        required: ["title", "body", "photo"],
      },
    },
    caption: { type: "string" },
  },
  required: ["slides", "caption"],
} as const;

export interface CardRequest {
  type: CardType;
  count: number;
  /** 담을 내용 (정보·경험 메모) */
  notes: string;
  hashtags: string[];
  /** 배경으로 쓸 내 사진 수 */
  photoCount: number;
  themeId?: string;
  /** 고른 트렌드 말투 */
  tone?: { style: string[]; phrases: string[]; examples: string[] };
}

export function buildCardPrompt(brief: ContentBrief, r: CardRequest): { system: string; user: string } {
  const roles = slideRoles(r.count);
  const t = CARD_TYPES.find((x) => x.id === r.type) ?? CARD_TYPES[0]!;
  const system = [
    "당신은 대학생 서포터즈의 인스타그램 카드뉴스 문구를 쓰는 에디터입니다. JSON으로만 답합니다.",
    `slides는 정확히 ${roles.length}장. 각 장의 역할 순서: ${roles.join(", ")}.`,
    `- cover: title만 (${COVER_MAX}자 이내). 피드에서 스쳐도 읽히는 한 문장. 답을 주지 말고 넘기고 싶게. body는 빈 문자열이거나 15자 이내 부제.`,
    "- hook2: 첫 장을 넘기지 않은 사람에게도 다시 보이는 장. 공감·문제 제기로 시작하는 짧은 제목 + 한 줄.",
    `- point: ${t.middle} title ${TITLE_MAX}자 이내, body ${BODY_MAX}자 이내. 한 장에 메시지 하나. 다음 장이 궁금하게 끝내도 좋음.`,
    "- summary: 앞 내용을 '✓ ' 줄 3개 이내로 요약 (저장할 이유).",
    "- cta: 저장·공유·팔로우 중 하나를 부탁하는 짧은 말.",
    "- photo: 사진을 배경으로 쓰기 좋은 장이면 사진 번호(0부터), 아니면 -1. 같은 사진을 여러 번 쓰지 마세요. 사진이 없으면 전부 -1.",
    "- 재료는 사용자가 준 '담을내용'과 제품·주제뿐입니다. 없는 사실·숫자·가격·후기·사람을 지어내지 마세요. 재료가 모자라면 '[여기에 ○○를 직접 적어 주세요]'처럼 빈칸으로 남깁니다.",
    "- 광고 문구처럼 과장하지 말고, 대학생이 친구에게 말하듯 담백하게. 이모지는 장마다 0~1개.",
    "- caption: 첫 줄은 사람들이 검색할 만한 문장(주제어 포함), 2~3줄로 카드 내용을 짧게 소개, 마지막 줄에 주어진 해시태그. 새 해시태그는 2개까지만.",
  ].join("\n");
  const user = JSON.stringify(
    {
      활동: brief.activityName,
      콘텐츠제목: brief.title,
      목적: brief.purpose,
      제품또는주제: brief.product,
      카드유형: `${t.name} (${t.desc})`,
      담을내용: r.notes,
      사진수: r.photoCount,
      해시태그: r.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" "),
      말투참고: r.tone && (r.tone.style.length || r.tone.phrases.length) ? r.tone : undefined,
    },
    null,
    1,
  );
  return { system, user };
}

export function normalizeDeck(raw: unknown, r: CardRequest): CardDeck | undefined {
  const o = (raw ?? {}) as { slides?: unknown; caption?: unknown };
  if (!Array.isArray(o.slides) || !o.slides.length) return undefined;
  const roles = slideRoles(r.count);
  const used = new Set<number>();
  const slides: CardSlide[] = roles.map((role, i) => {
    const s = (o.slides as Record<string, unknown>[])[i] ?? {};
    const p = Number(s.photo);
    const photo = Number.isInteger(p) && p >= 0 && p < r.photoCount && !used.has(p) ? p : undefined;
    if (photo !== undefined) used.add(photo);
    return {
      role,
      title: clip(s.title, role === "cover" ? COVER_MAX + 8 : TITLE_MAX + 10),
      body: typeof s.body === "string" ? s.body.trim().slice(0, BODY_MAX + 40) : "",
      ...(photo !== undefined ? { photo } : {}),
    };
  });
  if (slides.filter((s) => s.title).length < Math.ceil(roles.length / 2)) return undefined;
  return { type: r.type, themeId: r.themeId ?? "paper", slides, caption: typeof o.caption === "string" ? o.caption.trim().slice(0, 2200) : "" };
}

export async function cardDeckAI(llm: LLMClient, brief: ContentBrief, r: CardRequest, images: LLMImage[] = []): Promise<AiResult<CardDeck>> {
  const fallback = (note: string, usage = { inputTokens: 0, outputTokens: 0 }): AiResult<CardDeck> => ({
    value: fallbackDeck(brief, r.type, r.count, r.notes, r.themeId),
    source: "rules",
    usage,
    tier: llm.tier,
    note,
  });
  const { system, user } = buildCardPrompt(brief, { ...r, photoCount: Math.min(r.photoCount, images.length || r.photoCount) });
  let res;
  try {
    res = await llm.complete({ system, user, images: images.slice(0, 6), maxOutputTokens: 1800, json: true, schema: DECK_SCHEMA as unknown as Record<string, unknown> });
  } catch {
    return fallback("AI에 연결하지 못해 기본 틀을 드렸어요. 빈칸을 직접 채워 주세요.");
  }
  const usage = { inputTokens: res.inputTokens, outputTokens: res.outputTokens };
  let raw: unknown;
  try {
    raw = extractJson(res.text);
  } catch {
    raw = undefined;
  }
  const deck = normalizeDeck(raw, r);
  if (!deck) return fallback("AI 답이 카드 모양이 아니어서 기본 틀을 드렸어요.", usage);
  const all = deck.slides.flatMap((s) => [s.title, s.body]).join("\n") + "\n" + deck.caption;
  // 장 번호·단계 번호(1~장 수)는 구조라서 허용
  const ordinals = [...Array(deck.slides.length + 1).keys()].join(" ");
  const made = inventedNumbers(all, [ordinals, r.notes, brief.title, brief.product, brief.activityName, brief.purpose, r.hashtags.join(" "), ...(r.tone?.examples ?? [])]);
  if (made.length) return fallback(`AI가 내가 주지 않은 숫자(${made.slice(0, 3).join(", ")})를 넣어서 기본 틀을 드렸어요. 담을 내용에 숫자를 적어 주면 그대로 써요.`, usage);
  return { value: deck, source: "ai", usage, tier: llm.tier };
}

/* ------------------------------------------------------------------ */
/* 사진 게시물                                                          */
/* ------------------------------------------------------------------ */

export type PhotoStyle = "dump" | "story" | "single";

export const PHOTO_STYLES: { id: PhotoStyle; name: string; desc: string; tip: string }[] = [
  { id: "dump", name: "포토덤프", desc: "꾸미지 않은 일상 사진 여러 장", tip: "잘 나온 컷 위주로, 피식 웃게 되는 컷을 1~2장 섞으면 완성도가 올라가요." },
  { id: "story", name: "순서대로 기록", desc: "과정·하루를 시간 순서로", tip: "첫 장은 결과나 가장 눈에 띄는 장면, 그다음부터 시간 순서로." },
  { id: "single", name: "한 장 집중", desc: "제일 잘 나온 사진 한 장", tip: "한 장일수록 캡션 첫 줄이 중요해요." },
];

export interface PhotoPostPlan {
  /** 올릴 순서 (사진 번호) */
  order: number[];
  caption: string;
  /** 사진마다 한 줄 메모 (왜 그 자리인지) */
  notes: string[];
}

const PHOTO_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    order: { type: "array", items: { type: "integer" } },
    notes: { type: "array", items: { type: "string" } },
    caption: { type: "string" },
    question: { type: "string" },
  },
  required: ["order", "notes", "caption", "question"],
} as const;

export function buildPhotoPrompt(brief: ContentBrief, style: PhotoStyle, experience: string, hashtags: string[], count: number): { system: string; user: string } {
  const st = PHOTO_STYLES.find((x) => x.id === style) ?? PHOTO_STYLES[0]!;
  const system = [
    "당신은 대학생 서포터즈의 인스타그램 사진 게시물을 같이 고르는 에디터입니다. JSON으로만 답합니다.",
    `사진 ${count}장을 봅니다 (0번부터). 스타일: ${st.name} — ${st.desc}. ${st.tip}`,
    "- order: 올릴 순서로 사진 번호를 나열 (모든 번호를 한 번씩). 첫 장은 피드에서 멈추게 할 사진.",
    "- notes: order 순서대로 사진마다 왜 그 자리인지 15자 안팎 한 줄.",
    "- caption: 사용자가 말한 경험만 재료로. 첫 줄은 사람들이 검색할 만한 자연스러운 문장(제품·주제어 포함), 그다음 1~3줄 경험, 마지막 줄 해시태그(주어진 것 + 새로 2개까지). 사진에 보이는 것은 써도 되지만 숫자·가격·사람 이름은 지어내지 마세요.",
    "- 경험이 너무 짧아 캡션을 쓰기 어려우면 question에 물어볼 것 하나, 충분하면 빈 문자열.",
  ].join("\n");
  const user = JSON.stringify(
    { 활동: brief.activityName, 콘텐츠제목: brief.title, 제품또는주제: brief.product, 사용자경험: experience, 해시태그: hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ") },
    null,
    1,
  );
  return { system, user };
}

export function normalizePhotoPlan(raw: unknown, count: number): (PhotoPostPlan & { question: string }) | undefined {
  const o = (raw ?? {}) as Record<string, unknown>;
  const order: number[] = [];
  for (const v of Array.isArray(o.order) ? o.order : []) {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 0 && n < count && !order.includes(n)) order.push(n);
  }
  for (let i = 0; i < count; i++) if (!order.includes(i)) order.push(i);
  const caption = typeof o.caption === "string" ? o.caption.trim().slice(0, 2200) : "";
  if (!caption) return undefined;
  const notes = (Array.isArray(o.notes) ? o.notes : []).map((n) => clip(n, 40)).slice(0, count);
  return { order, notes, caption, question: clip(o.question, 300) };
}

export async function photoPostAI(
  llm: LLMClient,
  brief: ContentBrief,
  style: PhotoStyle,
  experience: string,
  hashtags: string[],
  images: LLMImage[],
): Promise<AiResult<PhotoPostPlan & { question: string }>> {
  const count = images.length;
  const tags = hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  const fallback = (note: string, usage = { inputTokens: 0, outputTokens: 0 }): AiResult<PhotoPostPlan & { question: string }> => ({
    value: {
      order: [...Array(count).keys()],
      notes: [],
      caption: `${experience.trim() || "[여기에 내 경험 한 줄을 직접 써 주세요]"}\n\n${tags}`.trim(),
      question: [...experience.trim()].length < 6 ? "캡션은 실제 경험으로만 써요. 이 사진들을 찍을 때 어떤 일이 있었는지 한두 문장만 알려 주세요." : "",
    },
    source: "rules",
    usage,
    tier: llm.tier,
    note,
  });
  if (!count) return fallback("사진을 먼저 올려 주세요.");
  const { system, user } = buildPhotoPrompt(brief, style, experience, hashtags, count);
  let res;
  try {
    res = await llm.complete({ system, user, images, maxOutputTokens: 1000, json: true, schema: PHOTO_SCHEMA as unknown as Record<string, unknown> });
  } catch {
    return fallback("AI에 연결하지 못해 올린 순서 그대로 두고 기본 캡션을 드렸어요.");
  }
  const usage = { inputTokens: res.inputTokens, outputTokens: res.outputTokens };
  let raw: unknown;
  try {
    raw = extractJson(res.text);
  } catch {
    raw = undefined;
  }
  const plan = normalizePhotoPlan(raw, count);
  if (!plan) return fallback("AI 답이 비어 기본 캡션을 드렸어요.", usage);
  const made = inventedNumbers(plan.caption, [experience, brief.title, brief.product, brief.activityName, tags]);
  if (made.length) return fallback(`AI가 내가 말하지 않은 숫자(${made.slice(0, 3).join(", ")})를 넣어서 기본 캡션을 드렸어요.`, usage);
  if (tags && !plan.caption.includes(tags.split(" ")[0]!)) plan.caption = `${plan.caption}\n\n${tags}`;
  return { value: plan, source: "ai", usage, tier: llm.tier };
}

export { ROLES as SLIDE_ROLES };
