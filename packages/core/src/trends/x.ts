/**
 * X(트위터) 공식 API로 "요즘 말투·뜨는 표현"을 읽는다.
 *
 * - 공식 최근 검색(/2/tweets/search/recent)만 쓴다. 크롤링하지 않는다.
 * - 쓴 만큼 돈이 나가므로(게시물 1개당 과금) 호출하는 쪽에서 하루 캐시·횟수 제한을 건다 (apps/web/lib/xtrends.ts).
 * - 화면에는 원문을 길게 옮기지 않는다: @아이디와 링크를 지운 짧은 발췌 + 원문 링크만.
 * - 생성에는 "말투·리듬 참고"로만 넘기고 문장을 그대로 쓰지 않게 한다.
 *
 * 이 파일은 Node 전용 API를 쓰지 않는다 (fetch는 주입 가능).
 */

import { extractKeywords } from "../account/lab.js";

export const X_SEARCH_URL = "https://api.x.com/2/tweets/search/recent";

export interface XPost {
  id: string;
  text: string;
  createdAt?: string;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  bookmarks: number;
}

export interface XTrendPost {
  id: string;
  /** @아이디·링크를 지운 짧은 발췌 (120자 이내) */
  excerpt: string;
  url: string;
  score: number;
  likes: number;
  reposts: number;
}

export interface XTrendSummary {
  query: string;
  keywords: string[];
  /** 반응 좋은 순 상위 글 */
  top: XTrendPost[];
  /** 함께 자주 나온 표현 (검색어 제외) */
  phrases: string[];
  /** 말투 특징 (사람이 읽는 한 줄씩) */
  style: string[];
  /** 읽은 글 수 */
  count: number;
  at: string;
}

/** 검색어 → X 검색식. 한국어 원글만, 리트윗·답글·링크 글(광고성) 제외. 512자 제한 */
export function buildXQuery(keywords: string[]): string {
  const kw = [...new Set(keywords.map((k) => k.trim().replace(/["()]/g, "")).filter((k) => k.length >= 2))].slice(0, 4);
  if (!kw.length) return "";
  const terms = kw.map((k) => (/\s/.test(k) ? `"${k}"` : k));
  const head = terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]!;
  return `${head} lang:ko -is:retweet -is:reply -has:links`.slice(0, 512);
}

export class XApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 최근 7일 검색. maxResults 10~100 (많을수록 비싸다) */
export async function searchRecentX(
  bearer: string,
  query: string,
  opts: { maxResults?: number; fetchImpl?: typeof fetch; base?: string } = {},
): Promise<XPost[]> {
  const n = Math.min(100, Math.max(10, Math.round(opts.maxResults ?? 20)));
  const url = new URL(opts.base ?? X_SEARCH_URL);
  url.searchParams.set("query", query);
  url.searchParams.set("max_results", String(n));
  url.searchParams.set("sort_order", "relevancy");
  url.searchParams.set("tweet.fields", "public_metrics,created_at,lang");
  const res = await (opts.fetchImpl ?? fetch)(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as {
    data?: { id: string; text: string; created_at?: string; public_metrics?: Record<string, number> }[];
    title?: string;
    detail?: string;
    errors?: { message?: string }[];
  };
  if (!res.ok) throw new XApiError(res.status, j.detail || j.title || j.errors?.[0]?.message || `X API ${res.status}`);
  return (j.data ?? []).map((d) => {
    const m = d.public_metrics ?? {};
    return {
      id: d.id,
      text: d.text,
      createdAt: d.created_at,
      likes: m.like_count ?? 0,
      reposts: m.retweet_count ?? 0,
      replies: m.reply_count ?? 0,
      quotes: m.quote_count ?? 0,
      bookmarks: m.bookmark_count ?? 0,
    };
  });
}

/** 반응 점수: 퍼가기·인용·저장을 좋아요보다 무겁게 */
export function engagement(p: XPost): number {
  return p.likes + 2 * p.reposts + 3 * p.quotes + p.replies + 2 * p.bookmarks;
}

/** @아이디·링크·해시태그 기호 정리 후 짧게 */
export function cleanExcerpt(text: string, max = 120): string {
  const t = text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/@[A-Za-z0-9_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const EMOJI = /\p{Extended_Pictographic}/u;
const POLITE = /(요|니다|세요|까요|죠)[.!?~ㅎㅋ\s]*$/;
const LAUGH = /ㅋㅋ|ㅎㅎ|ㅠㅠ|ㅜㅜ/;

/** 말투 특징을 숫자로 재서 한 줄 설명으로 */
export function describeStyle(posts: XPost[]): string[] {
  if (!posts.length) return [];
  const texts = posts.map((p) => cleanExcerpt(p.text, 1000)).filter(Boolean);
  if (!texts.length) return [];
  const avg = Math.round(texts.reduce((s, t) => s + t.length, 0) / texts.length);
  const share = (f: (t: string) => boolean) => texts.filter(f).length / texts.length;
  const polite = share((t) => t.split(/\n+/).some((l) => POLITE.test(l.trim())));
  const emoji = share((t) => EMOJI.test(t));
  const laugh = share((t) => LAUGH.test(t));
  const lines = share((t) => /\n/.test(t));
  const out = [avg <= 60 ? `짧게 끊어 써요 (평균 ${avg}자)` : avg <= 120 ? `두세 문장 정도 (평균 ${avg}자)` : `길게 풀어 써요 (평균 ${avg}자)`];
  out.push(polite >= 0.5 ? "존댓말(~요)이 많아요" : "반말·음슴체가 많아요");
  if (laugh >= 0.25) out.push("ㅋㅋ·ㅠㅠ 같은 표현을 자주 써요");
  out.push(emoji >= 0.4 ? "이모지를 꽤 써요" : "이모지는 적게 써요");
  if (lines >= 0.4) out.push("줄바꿈으로 리듬을 줘요");
  return out;
}

/** 검색 결과 → 화면·생성에 쓸 요약 */
export function summarizeX(posts: XPost[], keywords: string[], query: string, at: string, topN = 6): XTrendSummary {
  const ranked = [...posts].sort((a, b) => engagement(b) - engagement(a));
  const top = ranked
    .map((p) => ({ id: p.id, excerpt: cleanExcerpt(p.text), url: `https://x.com/i/web/status/${p.id}`, score: engagement(p), likes: p.likes, reposts: p.reposts }))
    .filter((p) => p.excerpt.length >= 8)
    .slice(0, topN);
  const skip = new Set(keywords.map((k) => k.toLowerCase()));
  const counts = new Map<string, number>();
  for (const p of posts) {
    for (const w of new Set(extractKeywords(cleanExcerpt(p.text, 1000), 8))) {
      const k = w.toLowerCase();
      if (w.startsWith("@") || skip.has(k) || [...skip].some((s) => k.includes(s))) continue;
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  const phrases = [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w);
  return { query, keywords, top, phrases, style: describeStyle(posts), count: posts.length, at };
}
