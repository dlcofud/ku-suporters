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
  /** 내 관심과 겹친 단어 (왜 추천됐는지) */
  why?: string[];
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
  /** 관련 없거나 거친 글이라 뺀 수 */
  dropped?: number;
  at: string;
}

/** "새내기AI"처럼 붙은 한글·영문·숫자를 나눈다 → ["새내기", "AI"] */
export function splitCompound(w: string): string[] {
  return w
    .replace(/([가-힣])([A-Za-z0-9])/g, "$1 $2")
    .replace(/([A-Za-z0-9])([가-힣])/g, "$1 $2")
    .split(/\s+/)
    .map((x) => x.replace(/["()#]/g, "").trim())
    .filter((x) => x.length >= 2 || /^[A-Za-z]{2,}$/.test(x) || /^[가-힣]{2,}$/.test(x));
}

/**
 * 검색어 → X 검색식.
 * - 쉼표로 나눈 묶음은 "그중 하나"(OR), 묶음 안의 띄어쓰기는 "모두 포함"(AND)
 * - "새내기AI" 같은 합성어는 "새내기 AI"(둘 다 포함)로 바꾼다 → 그대로 검색하면 거의 안 나온다
 * - 한국어 원글만, 리트윗·답글·링크 글(광고성) 제외. 512자 제한
 */
export function buildXQuery(groups: string[]): string {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const g of groups) {
    const words = [...new Set(g.split(/\s+/).flatMap(splitCompound))].slice(0, 4);
    if (!words.length) continue;
    const key = words.join(" ").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(words.length > 1 ? `(${words.join(" ")})` : words[0]!);
    if (terms.length >= 4) break;
  }
  if (!terms.length) return "";
  const head = terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]!;
  return `${head} lang:ko -is:retweet -is:reply -has:links`.slice(0, 512);
}

/** 검색식에 들어간 단어들 (관련도 계산용) */
export function queryWords(groups: string[]): string[] {
  return [...new Set(groups.flatMap((g) => g.split(/\s+/).flatMap(splitCompound)).map((w) => w.toLowerCase()))];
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

/** 거친 말·욕설 (예시·표현에서 뺀다) */
const ROUGH = /(ㅈㄴ|존나|졸라|ㅅㅂ|시발|씨발|씨바|ㅆㅂ|개새|병신|ㅂㅅ|ㅁㅊ|미친놈|지랄|좆|닥쳐)/;
/** 자모만 있는 말(ㅋㅋ, ㅈㄴ)은 '자주 나온 표현'에서 뺀다 */
const JAMO_ONLY = /^[ㄱ-ㅎㅏ-ㅣ]+$/;

export interface RankContext {
  /** 검색어에 들어간 단어 */
  query: string[];
  /** 내 관심 단어 (계정 한 단어, 실험실 답에서 뽑은 단어, 관심 분야, 전에 고른 글의 단어) */
  interests: string[];
}

/**
 * '좋아요 수'만이 아니라 '나한테 추천될 만한' 순서로.
 *   관심 단어와 겹칠수록 ↑ (가장 크게), 반응(좋아요·퍼가기·저장)은 로그로 눌러서 ↑,
 *   너무 짧거나 해시태그·거친 말 위주면 ↓ / 뺌
 */
export function rankForUser(posts: XPost[], ctx: RankContext): { post: XPost; score: number; why: string[] }[] {
  const interests = [...new Set(ctx.interests.flatMap(splitCompound).map((w) => w.toLowerCase()))].filter((w) => !ctx.query.includes(w));
  return posts
    .map((p) => {
      const text = cleanExcerpt(p.text, 1000);
      const low = text.toLowerCase();
      const why = interests.filter((w) => low.includes(w));
      const qHit = ctx.query.filter((w) => low.includes(w)).length;
      const body = text.replace(/#[^\s#]+/g, "").trim();
      let score = 3 * why.length + qHit + Math.log10(1 + engagement(p));
      if (body.length < 12) score -= 2;
      if (body.length >= 20 && body.length <= 160) score += 0.5;
      if (ROUGH.test(text)) score -= 4;
      return { post: p, score: Math.round(score * 100) / 100, why };
    })
    .filter((x) => !ROUGH.test(x.post.text) || x.why.length > 0)
    .sort((a, b) => b.score - a.score);
}

/** 검색 결과 → 화면·생성에 쓸 요약 (내 관심 순) */
export function summarizeX(posts: XPost[], keywords: string[], query: string, at: string, topN = 6, interests: string[] = []): XTrendSummary {
  const qWords = queryWords(keywords);
  const ranked = rankForUser(posts, { query: qWords, interests });
  const top = ranked
    .map(({ post: p, score, why }) => ({ id: p.id, excerpt: cleanExcerpt(p.text), url: `https://x.com/i/web/status/${p.id}`, score, likes: p.likes, reposts: p.reposts, why }))
    .filter((p) => p.excerpt.replace(/#[^\s#]+/g, "").trim().length >= 8)
    .slice(0, topN);
  const kept = ranked.map((r) => r.post);
  const counts = new Map<string, number>();
  for (const p of kept) {
    for (const w of new Set(extractKeywords(cleanExcerpt(p.text, 1000), 8))) {
      const k = w.toLowerCase();
      if (w.startsWith("@") || JAMO_ONLY.test(w) || ROUGH.test(w) || qWords.includes(k) || qWords.some((q) => k.includes(q))) continue;
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  const phrases = [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w);
  return { query, keywords, top, phrases, style: describeStyle(kept), count: posts.length, dropped: posts.length - kept.length, at };
}
