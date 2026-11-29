import { createHash } from "node:crypto";
import { trends, type account } from "@supportlab/core";
import { files } from "./repo";
import { getLLM, llmStatus } from "./llm";
import { loadHashtags } from "./hashtags";

/**
 * X 트렌드 읽기 (공식 API, 쓴 만큼 과금).
 *
 * 돈이 새지 않게:
 * - 같은 검색어는 하루(한국 시간) 한 번만 부르고 결과를 Storage에 JSON으로 캐시해 모두가 같이 쓴다.
 * - 하루에 새로 부르는 횟수를 X_DAILY_FETCH_MAX(기본 10)로 막는다. 한 번에 X_MAX_RESULTS(기본 20)개만 읽는다.
 *   → 최악이어도 하루 10 × 20개 × $0.005 = $1
 * - 키(X_BEARER_TOKEN)는 Vercel 환경 변수에만 둔다.
 */

/** 하루 캐시에는 정리한 글(@아이디·링크 제거, 280자)과 지표만 둔다. 순서는 사용자마다 다르게 매긴다 */
interface XCache {
  query: string;
  posts: trends.XPost[];
  at: string;
}

export type XTrendResult =
  | ({ ok: true; cached: boolean } & trends.XTrendSummary)
  | { ok: false; reason: "off" | "limit" | "empty" | "error"; message: string };

const kstDay = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const num = (v: string | undefined, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || d));

/** 붙여넣기 실수 정리: 앞뒤 공백·줄바꿈, 따옴표, "Bearer " 접두어 */
export function cleanBearer(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "").trim();
}

export function xTrendsOn(): boolean {
  return !!cleanBearer(process.env.X_BEARER_TOKEN);
}

export function normalizeKeywords(raw: string[]): string[] {
  return [...new Set(raw.map((k) => k.trim().replace(/\s+/g, " ").slice(0, 40)).filter((k) => k.length >= 2))].slice(0, 4);
}

/** 내 관심 단어: 계정 한 단어 · 실험실 답에서 뽑은 단어 · 관심 분야 · 전에 고른 글의 단어 */
export function interestWords(kit: account.AccountState | undefined): string[] {
  if (!kit) return [];
  const words = [
    kit.lab?.brew?.word ?? "",
    ...(kit.lab?.ingredients ?? []).flatMap((i) => i.words ?? []),
    ...(kit.profile?.interest ?? "").split(/[,·\s]+/),
    ...(kit.trendLikes ?? []),
  ];
  return [...new Set(words.map((w) => w.trim()).filter((w) => w.length >= 2 && !w.startsWith("@")))].slice(0, 40);
}

async function readJson<T>(key: string): Promise<T | undefined> {
  const b = await files.read(key).catch(() => undefined);
  if (!b) return undefined;
  try {
    return JSON.parse(b.toString("utf8")) as T;
  } catch {
    return undefined;
  }
}

const writeJson = (key: string, v: unknown) => files.put(key, Buffer.from(JSON.stringify(v)), "application/json");

/** 비슷한 말: 단어마다 한 번 AI에게 묻고 Storage에 오래 둔다 (AI가 없거나 실패하면 기본 사전만) */
async function synonymsFor(words: string[]): Promise<Record<string, string[]>> {
  // v2: 맥락을 주고 넓어지는 말(1학년)·엉뚱한 말(지각생)을 빼도록 바꿔서 예전 캐시는 버린다
  const key = (w: string) => `cache/xsyn2/${createHash("sha1").update(w.toLowerCase()).digest("hex").slice(0, 16)}.json`;
  const out: Record<string, string[]> = {};
  const missing: string[] = [];
  for (const w of words) {
    const hit = await readJson<string[]>(key(w));
    if (hit) out[w] = hit;
    else missing.push(w);
  }
  if (missing.length && llmStatus().mode !== "demo") {
    try {
      const got = await trends.synonymsWithLLM(getLLM(), missing);
      for (const w of missing) {
        out[w] = got[w] ?? [];
        await writeJson(key(w), out[w]).catch(() => undefined);
      }
    } catch (e) {
      console.error("[x] 비슷한 말 실패", e instanceof Error ? e.message.slice(0, 120) : e);
    }
  }
  return out;
}

/** AI 관련도 (검색어 · 내 관심이 같으면 하루 한 번만 묻는다) */
async function aiScores(c: XCache, words: string[], interests: string[], account: string): Promise<Record<string, number> | undefined> {
  if (!c.posts.length || llmStatus().mode === "demo") return undefined;
  const key = `cache/xrank/${kstDay()}/${createHash("sha1").update(`${c.query}|${account}|${interests.slice(0, 12).join(",")}`).digest("hex").slice(0, 16)}.json`;
  const hit = await readJson<Record<string, number>>(key);
  if (hit) return hit;
  try {
    const got = await trends.relevanceWithLLM(getLLM(), c.posts.map((p) => ({ id: p.id, text: p.text })), { words: [...words, ...interests.slice(0, 8)], account });
    if (Object.keys(got).length) await writeJson(key, got).catch(() => undefined);
    return got;
  } catch (e) {
    console.error("[x] AI 관련도 실패", e instanceof Error ? e.message.slice(0, 120) : e);
    return undefined;
  }
}

export async function getXTrends(rawKeywords: string[], interests: string[] = [], account = ""): Promise<XTrendResult> {
  const keywords = normalizeKeywords(rawKeywords);
  const words = trends.conceptWords(keywords);
  if (!words.length) return { ok: false, reason: "empty", message: "검색어를 2글자 이상 넣어 주세요." };
  const concepts = trends.withSynonyms(words, await synonymsFor(words));
  const tags = trends.tagsFor(await loadHashtags(), concepts);
  const query = trends.buildConceptQuery(concepts, undefined, tags);
  const day = kstDay();
  const slug = createHash("sha1").update(query).digest("hex").slice(0, 16);
  const cacheKey = `cache/xtrends/${day}/${slug}.json`;
  const summarize = async (c: XCache, cached: boolean): Promise<XTrendResult> => ({
    ok: true,
    cached,
    ...trends.summarizeX(c.posts, keywords, c.query, c.at, 6, interests, concepts, await aiScores(c, words, interests, account), tags),
  });
  const hit = await readJson<XCache>(cacheKey);
  if (hit?.posts) return await summarize(hit, true);

  const token = cleanBearer(process.env.X_BEARER_TOKEN);
  if (!token) return { ok: false, reason: "off", message: "X 연결이 아직 안 돼 있어요. 릴스 형식 카드만 골라도 만들 수 있어요." };

  const countKey = `cache/xtrends/${day}/_count.json`;
  const max = num(process.env.X_DAILY_FETCH_MAX, 10, 0, 200);
  let used = (await readJson<{ n: number }>(countKey))?.n ?? 0;
  if (used >= max) return { ok: false, reason: "limit", message: "오늘 새로 불러올 수 있는 횟수를 다 썼어요. 이미 불러온 검색어는 계속 볼 수 있어요." };
  const spend = async () => {
    used += 1;
    await writeJson(countKey, { n: used }).catch(() => undefined);
  };
  await spend();

  try {
    const maxResults = num(process.env.X_MAX_RESULTS, 20, 10, 100);
    let posts = await trends.searchRecentX(token, query, { maxResults });
    // 두 단어 모두 맞는 글이 적으면 한 단어만 맞는 글도 더 가져온다 (하루 횟수 안에서만)
    if (words.length === 2 && posts.length < 8 && used < max) {
      await spend();
      const more = await trends.searchRecentX(token, trends.buildConceptQuery(concepts, 1, tags), { maxResults }).catch(() => []);
      const seen = new Set(posts.map((p) => p.id));
      posts = [...posts, ...more.filter((p) => !seen.has(p.id))];
    }
    const cache: XCache = { query, at: new Date().toISOString(), posts: posts.map((p) => ({ ...p, text: trends.cleanExcerpt(p.text, 280) })) };
    await writeJson(cacheKey, cache).catch((e) => console.error("[x] 캐시 저장 실패", e instanceof Error ? e.message : e));
    return await summarize(cache, false);
  } catch (e) {
    const status = e instanceof trends.XApiError ? e.status : 0;
    // 키 자체는 남기지 않고, 모양만 남겨 원인을 찾는다
    console.error("[x] 검색 실패", { status, message: e instanceof Error ? e.message.slice(0, 200) : String(e), tokenLength: token.length, tokenStartsWithAAAA: token.startsWith("AAAA") });
    const message =
      status === 401 || status === 403
        ? "X 키가 맞지 않거나 권한이 없어요. 관리자에게 알려 주세요."
        : status === 402
          ? "X API 크레딧이 떨어졌어요. 관리자에게 알려 주세요."
          : status === 429
            ? "X가 잠시 요청을 막았어요. 조금 뒤에 다시 해 주세요."
            : "X에서 불러오지 못했어요. 조금 뒤에 다시 해 주세요.";
    return { ok: false, reason: "error", message };
  }
}
