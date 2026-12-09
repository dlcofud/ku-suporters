/**
 * Apify로 인스타 릴스 영상 받기 (참고 릴스 분석용).
 * - 사용자가 직접 붙여 넣은 공개 릴스 링크 한 개만 받는다. 프로필·해시태그를 훑지 않는다.
 * - 받은 영상은 분석에만 쓰고 바로 지운다. 저장·재게시하지 않는다.
 * - 키(APIFY_TOKEN)는 서버 환경 변수로만. 비용 상한(APIFY_MAX_USD, 기본 0.05달러)을 실행마다 건다.
 * 2026-12-09 사용자 결정 (docs/DECISIONS.md)
 */
import { content } from "@supportlab/core";
export type ReelMeta = content.ReelMeta;
export const { reelShortcode, safeVideoUrl, readReelItem } = content;

export function apifyOn(): boolean {
  return !!process.env.APIFY_TOKEN;
}

/** 릴스 링크 하나 → 영상 주소 + 정보. 실패하면 이유를 던진다 */
export async function fetchReel(url: string, fetchImpl: typeof fetch = fetch): Promise<{ videoUrl: string; meta: ReelMeta }> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN이 없어요");
  const actor = (process.env.APIFY_REEL_ACTOR || "apify~instagram-reel-scraper").replace("/", "~");
  const maxUsd = Number(process.env.APIFY_MAX_USD) || 0.05;
  const api = `https://api.apify.com/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items?timeout=50&maxItems=1&maxTotalChargeUsd=${maxUsd}`;
  let res: Response;
  try {
    res = await fetchImpl(api, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: [url], resultsLimit: 1 }),
      signal: AbortSignal.timeout(58_000),
    });
  } catch (e) {
    throw new Error(`Apify에 연결하지 못했어요 (${e instanceof Error ? e.name : "오류"})`);
  }
  if (res.status === 401) throw new Error("Apify 토큰이 맞지 않아요. APIFY_TOKEN을 확인해 주세요");
  if (res.status === 402) throw new Error("Apify 크레딧이 모자라요");
  if (!res.ok) throw new Error(`Apify 오류 ${res.status}`);
  const items = (await res.json().catch(() => [])) as Record<string, unknown>[];
  const first = Array.isArray(items) ? items.find((x) => x && typeof x === "object" && !("error" in x)) : undefined;
  if (!first) throw new Error("릴스를 찾지 못했어요. 공개 계정의 릴스 링크인지 확인해 주세요");
  const r = readReelItem(first);
  if (!r.videoUrl) throw new Error("릴스 영상 주소를 받지 못했어요");
  return { videoUrl: r.videoUrl, meta: r.meta };
}

/** 영상 받기 (최대 maxBytes). 넘으면 멈춘다 */
export async function downloadVideo(url: string, maxBytes = 60 * 1024 * 1024, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const safe = safeVideoUrl(url);
  if (!safe) throw new Error("영상 주소가 허용된 곳이 아니에요");
  const res = await fetchImpl(safe, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`영상을 받지 못했어요 (${res.status})`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("영상이 너무 커요");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
