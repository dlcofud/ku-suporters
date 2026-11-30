/**
 * 네이버 블로그 원고.
 *
 * 조사해서 정한 기준 (2026)
 * - 네이버는 2020년에 블로그 글쓰기 API를 닫았다 → 자동 게시 대신 "완성 원고 + 사진 순서"를 만들어 복사해 붙인다.
 * - 광고 표기: 2024년 12월부터 대가를 받은 글은 "제목이나 본문 첫 부분"에 광고임을 밝혀야 한다.
 *   끝에 "소정의 원고료를…"만 붙이는 방식은 안 된다 → 본문 첫 줄에 광고 문구를 둔다.
 * - 서포터즈·기자단 미션: 보통 공백 제외 1,000~1,500자 이상, 사진 10장 안팎, 키워드 제목 1회·본문 3~4회.
 * - 노출(C-Rank·D.I.A.): 직접 찍은 사진, 실제 경험, 구체적 사실. 남과 비슷한 문장·사진, 키워드 과다 반복, 외부 링크 반복은 불리.
 *
 * 원칙: 사용자가 말한 경험만 재료로 쓴다. 지어낸 숫자가 보이면 AI 결과를 쓰지 않는다.
 * Node 전용 API를 쓰지 않는다.
 */
import type { LLMClient, LLMImage } from "../llm/index.js";
import { extractJson } from "../llm/index.js";
import type { ContentBrief, AiResult } from "./ai.js";
import { inventedNumbers } from "./ai.js";
import { countText } from "../apply/webform.js";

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

export function fallbackBlog(brief: ContentBrief, m: BlogMission, experience: string, photoCount: number): BlogDraft {
  const kw = m.keyword.trim() || brief.product;
  const lines = experience.split(/\n+|(?<=[.!?])\s+/).map((l) => l.trim()).filter(Boolean);
  const per = Math.max(1, Math.ceil(photoCount / 4));
  const ph = (k: number) => [...Array(photoCount).keys()].slice(k * per, (k + 1) * per);
  return {
    title: `${kw} 직접 써 본 후기 · ${brief.title}`.slice(0, 60),
    adLine: m.adLine,
    intro: `안녕하세요! 오늘은 ${kw}에 대해 직접 써 보고 느낀 점을 정리해 보려고 해요.`,
    sections: [
      { heading: `${kw}, 처음 받아 봤을 때`, body: lines[0] ?? "[여기에 처음 받아 보고 느낀 점을 직접 적어 주세요]", photos: ph(0) },
      { heading: "직접 써 보니", body: lines.slice(1, 3).join(" ") || "[여기에 실제로 써 본 상황과 좋았던 점을 직접 적어 주세요]", photos: ph(1) },
      { heading: "아쉬웠던 점", body: lines[3] ?? "[여기에 솔직하게 아쉬웠던 점 하나를 적어 주세요]", photos: ph(2) },
      { heading: "이런 분께 추천해요", body: "[여기에 어떤 사람에게 맞을지 적어 주세요]", photos: ph(3) },
    ],
    outro: `지금까지 ${kw} 후기였어요. 궁금한 점은 댓글로 남겨 주세요!`,
    tags: [kw, brief.product, "서포터즈"].filter((v, i, a) => v && a.indexOf(v) === i),
  };
}

const BLOG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    intro: { type: "string" },
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { heading: { type: "string" }, body: { type: "string" }, photos: { type: "array", items: { type: "integer" } } },
        required: ["heading", "body", "photos"],
      },
    },
    outro: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    question: { type: "string" },
  },
  required: ["title", "intro", "sections", "outro", "tags", "question"],
} as const;

export function buildBlogPrompt(brief: ContentBrief, m: BlogMission, experience: string, photoCount: number, guide: string): { system: string; user: string } {
  const system = [
    "당신은 대학생 서포터즈의 네이버 블로그 원고를 같이 쓰는 에디터입니다. JSON으로만 답합니다.",
    "규칙:",
    `- title: 60자 이내. 키워드를 앞쪽에 한 번 자연스럽게. 낚시성·과장 표현 금지.`,
    `- 본문(intro+sections+outro)은 공백 제외 ${m.minChars}자 이상 ${Math.round(m.minChars * 1.4)}자 이하. sections는 4~6개, heading은 소제목(20자 이내).`,
    `- 키워드는 본문에 ${m.keywordTimes}~${m.keywordTimes + 2}번만. 억지로 반복하지 마세요.`,
    `- 사진 ${photoCount}장(0번부터)을 내용에 맞는 섹션의 photos에 나눠 넣습니다. 모든 사진을 한 번씩. 사진에 보이는 것은 묘사해도 됩니다.`,
    "- 재료는 사용자가 말한 경험·사진뿐입니다. 말하지 않은 경험·숫자·가격·성능 수치·사람을 지어내지 마세요. 재료가 모자란 섹션은 '[여기에 ○○를 직접 적어 주세요]'로 남깁니다.",
    "- 말투: 친구에게 말하듯 '~했어요'체. 짧은 문단(2~3문장)으로. 장점만 늘어놓지 말고 솔직한 아쉬운 점 하나.",
    "- 광고 표기 문구는 따로 붙이므로 본문에 쓰지 마세요.",
    "- tags: 5~10개, # 없이.",
    "- 경험이 너무 적어 절반 넘게 빈칸이 되면 question에 물어볼 것 하나, 아니면 빈 문자열.",
  ].join("\n");
  const user = JSON.stringify(
    { 활동: brief.activityName, 콘텐츠제목: brief.title, 목적: brief.purpose, 제품또는주제: brief.product, 키워드: m.keyword, 사용자경험: experience, 미션가이드: guide || undefined, 사진수: photoCount },
    null,
    1,
  );
  return { system, user };
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function normalizeBlog(raw: unknown, m: BlogMission, photoCount: number): (BlogDraft & { question: string }) | undefined {
  const o = (raw ?? {}) as Record<string, unknown>;
  const used = new Set<number>();
  const sections: BlogSection[] = (Array.isArray(o.sections) ? o.sections : []).slice(0, 8).map((s: Record<string, unknown>) => {
    const photos: number[] = [];
    for (const v of Array.isArray(s?.photos) ? s.photos : []) {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 0 && n < photoCount && !used.has(n)) (used.add(n), photos.push(n));
    }
    return { heading: clip(s?.heading, 40), body: clip(s?.body, 1500), photos };
  }).filter((s) => s.body);
  const title = clip(o.title, 80);
  if (!title || sections.length < 2) return undefined;
  // 빠진 사진은 마지막 섹션에
  const missing = [...Array(photoCount).keys()].filter((n) => !used.has(n));
  if (missing.length) sections[sections.length - 1]!.photos.push(...missing);
  return {
    title,
    adLine: m.adLine,
    intro: clip(o.intro, 800),
    sections,
    outro: clip(o.outro, 600),
    tags: (Array.isArray(o.tags) ? o.tags : []).map((t) => clip(t, 30).replace(/^#/, "").replace(/\s+/g, "")).filter(Boolean).slice(0, 10),
    question: clip(o.question, 300),
  };
}

export async function blogAI(
  llm: LLMClient,
  brief: ContentBrief,
  m: BlogMission,
  experience: string,
  guide: string,
  images: LLMImage[],
  photoCount: number,
): Promise<AiResult<BlogDraft & { question: string }>> {
  const fallback = (note: string, usage = { inputTokens: 0, outputTokens: 0 }): AiResult<BlogDraft & { question: string }> => ({
    value: { ...fallbackBlog(brief, m, experience, photoCount), question: [...experience.trim()].length < 20 ? "블로그는 실제 경험이 가장 중요해요. 언제·어디서 써 봤는지, 좋았던 점과 아쉬운 점을 몇 문장 알려 주세요." : "" },
    source: "rules",
    usage,
    tier: llm.tier,
    note,
  });
  if ([...experience.trim()].length < 6) return fallback("경험을 적어 주면 그걸로 원고를 써요. 지금은 빈칸이 있는 기본 틀이에요.");
  const { system, user } = buildBlogPrompt(brief, m, experience, photoCount, guide);
  let res;
  try {
    res = await llm.complete({ system, user, images: images.slice(0, 8), maxOutputTokens: 4000, json: true, schema: BLOG_SCHEMA as unknown as Record<string, unknown>, timeoutMs: 90_000 });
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
  const d = normalizeBlog(raw, m, photoCount);
  if (!d) return fallback("AI 답이 원고 모양이 아니어서 기본 틀을 드렸어요.", usage);
  const made = inventedNumbers([d.title, blogBody(d), d.tags.join(" ")].join("\n"), [experience, guide, brief.title, brief.product, brief.activityName, brief.purpose, m.keyword, m.adLine]);
  if (made.length) return fallback(`AI가 내가 말하지 않은 숫자(${made.slice(0, 3).join(", ")})를 넣어서 기본 틀을 드렸어요. 경험에 숫자를 적어 주면 그대로 써요.`, usage);
  return { value: d, source: "ai", usage, tier: llm.tier };
}
