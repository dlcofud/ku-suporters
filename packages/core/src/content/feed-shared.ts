/**
 * 카드뉴스·게시물·블로그에서 화면(브라우저)과 서버가 같이 쓰는 상수와 순수 함수.
 * AI 지시문(프롬프트)은 여기에 두지 않는다 — 이 파일은 브라우저 번들에 들어간다.
 */
import { countText } from "../apply/webform.js";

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
  example: string;
}

export const CARD_TYPES: CardTypeInfo[] = [
  { id: "info", name: "정보 정리형", desc: "알아 두면 좋은 것을 한 장에 하나씩", example: "시험 기간에 쓰기 좋은 기능 5가지" },
  { id: "steps", name: "따라 하기형", desc: "순서대로 따라 하게 1 → 2 → 3", example: "처음 써 보는 사람을 위한 설정 순서" },
  { id: "compare", name: "비교형", desc: "전과 후, A와 B를 나란히", example: "쓰기 전 vs 쓴 후, 내 하루가 달라진 점" },
  { id: "story", name: "스토리형", desc: "내 경험을 장면처럼 이어서", example: "첫 서포터즈 미션을 하며 생긴 일" },
  { id: "checklist", name: "체크리스트형", desc: "저장해 두고 꺼내 보는 목록", example: "여행 전 챙길 것 체크리스트" },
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

export type PostMode = "photo" | "card" | "carousel";
/** 사진처럼 첫 장 위에 문구를 얹는 모드 */
export const isPhotoLike = (m: PostMode) => m === "photo" || m === "carousel";
export type OverlayPos = "top" | "bottom" | "center";

export const POST_MODES: { id: PostMode; name: string; desc: string }[] = [
  { id: "photo", name: "사진 + 문구", desc: "인상적인 사진 한 장 위에 짧은 문구. 설명은 캡션에" },
  { id: "card", name: "카드 한 장", desc: "글씨 중심 카드 한 장. 설명은 캡션에" },
  { id: "carousel", name: "캐러셀 (여러 장)", desc: "사진 2~10장을 넘겨 보게. 첫 장에만 짧은 문구, 설명은 캡션에" },
];

/** 사진 위 문구 최대 글자 수 (이미지의 10~25%를 넘지 않게) */
export const HEADLINE_MAX = 16;
export const SUB_MAX = 24;
/** 카드 한 장 본문 */
export const SINGLE_BODY_MAX = 80;

export interface PostPlan {
  mode: PostMode;
  /** 후보 사진 중 고른 번호 (사진 모드) */
  pick: number;
  headline: string;
  sub: string;
  /** 카드 한 장 본문 */
  body: string;
  position: OverlayPos;
  caption: string;
  /** 왜 이 사진인지 한 줄 */
  why: string;
}

export function postChecks(p: Pick<PostPlan, "mode" | "headline" | "sub" | "body" | "caption">): string[] {
  const out: string[] = [];
  const h = [...p.headline].length;
  if (isPhotoLike(p.mode) && h > HEADLINE_MAX) out.push(`사진 위 문구가 ${h}자예요. 글자가 사진을 많이 가리면 반응이 떨어져요 (${HEADLINE_MAX}자 안 추천).`);
  if (isPhotoLike(p.mode) && [...p.sub].length > SUB_MAX) out.push(`작은 문구는 ${SUB_MAX}자 안이 좋아요.`);
  if (p.mode === "card" && [...p.body].length > SINGLE_BODY_MAX) out.push(`카드 본문이 길어요. 자세한 설명은 캡션으로 옮겨 보세요 (${SINGLE_BODY_MAX}자 안).`);
  const first = p.caption.split("\n")[0] ?? "";
  if ([...first].length > 40) out.push("캡션 첫 줄이 길어요. '더 보기' 전에 보이는 첫 줄에 핵심만 넣어 보세요.");
  if (p.caption.split("\n").filter((l) => l.trim()).length < 3) out.push("캡션에 자세한 설명(2~5줄)을 더하면 댓글이 늘어요.");
  return out;
}

export interface BlogMission {
  /** 검색 키워드 (제목에 1번, 본문에 keywordTimes번) */
  keyword: string;
  keywordTimes: number;
  /** 공백 제외 최소 글자 수 */
  minChars: number;
  minPhotos: number;
  /** 본문 첫 줄 광고 표기 */
  adLine: string;
}

export interface BlogSection {
  heading: string;
  body: string;
  /** 이 문단 위에 넣을 사진 번호들 (0부터) */
  photos: number[];
}

export interface BlogDraft {
  title: string;
  adLine: string;
  intro: string;
  sections: BlogSection[];
  outro: string;
  tags: string[];
}

export const BLOG_DEFAULT: Omit<BlogMission, "keyword" | "adLine"> = { keywordTimes: 3, minChars: 1200, minPhotos: 8 };

export function defaultAdLine(activityName: string, brand: string): string {
  return `[광고] 이 글은 ${activityName} 활동으로 ${brand || "브랜드"}로부터 제품(또는 활동 지원)을 받아 작성했어요.`;
}

/** 원고를 블로그에 붙여 넣을 글로 (사진 자리는 [사진 n]) */
export function blogToText(d: BlogDraft): string {
  const parts: string[] = [d.adLine, "", d.intro, ""];
  for (const s of d.sections) {
    if (s.heading) parts.push(`■ ${s.heading}`, "");
    for (const p of s.photos) parts.push(`[사진 ${p + 1}]`);
    if (s.photos.length) parts.push("");
    parts.push(s.body, "");
  }
  parts.push(d.outro);
  if (d.tags.length) parts.push("", d.tags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" "));
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** 글 본문만 (광고 문구·사진 자리·태그 제외) — 글자 수 셀 때 */
export function blogBody(d: BlogDraft): string {
  return [d.intro, ...d.sections.flatMap((s) => [s.heading, s.body]), d.outro].join("\n");
}

const occurrences = (text: string, word: string) => {
  const w = word.trim();
  if (!w) return 0;
  return text.split(w).length - 1;
};

export interface BlogCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/** 미션 기준 자동 점검 */
export function blogChecks(d: BlogDraft, m: BlogMission, photoCount: number): BlogCheck[] {
  const body = blogBody(d);
  const chars = countText(body, "no-space");
  const kw = m.keyword.trim();
  const inTitle = kw ? occurrences(d.title, kw) : 0;
  const inBody = kw ? occurrences(body, kw) : 0;
  const placed = new Set(d.sections.flatMap((s) => s.photos)).size;
  const adFirst = /광고|협찬|제공받|지원받|원고료/.test(d.adLine) || /광고|협찬/.test(d.title);
  const out: BlogCheck[] = [
    { label: "광고 표기", ok: adFirst && !!d.adLine.trim(), detail: adFirst ? "본문 첫 줄에 있어요" : "제목이나 본문 첫 줄에 '광고'를 밝혀야 해요 (2024.12 공정위 지침)" },
    { label: "글자 수", ok: chars >= m.minChars, detail: `공백 제외 ${chars.toLocaleString()}자 / ${m.minChars.toLocaleString()}자 이상` },
    { label: "사진", ok: photoCount >= m.minPhotos, detail: `${photoCount}장 / ${m.minPhotos}장 이상${photoCount && placed < photoCount ? ` · 원고에 넣은 사진 ${placed}장` : ""}` },
  ];
  if (kw) {
    out.push({ label: "제목 키워드", ok: inTitle >= 1, detail: inTitle ? `'${kw}' 들어감` : `제목에 '${kw}'를 넣어 주세요` });
    out.push({
      label: "본문 키워드",
      ok: inBody >= m.keywordTimes && inBody <= m.keywordTimes + 4,
      detail: `${inBody}번 / ${m.keywordTimes}번 이상${inBody > m.keywordTimes + 4 ? " · 너무 많으면 오히려 노출이 떨어져요" : ""}`,
    });
  }
  const blanks = (blogToText(d).match(/\[여기에[^\]]*\]/g) ?? []).length;
  if (blanks) out.push({ label: "빈칸", ok: false, detail: `직접 채울 빈칸 ${blanks}곳` });
  return out;
}

