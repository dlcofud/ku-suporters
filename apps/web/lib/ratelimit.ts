import { headers } from "next/headers";

/**
 * 횟수 제한 (남용·비용 폭탄 막기).
 * 서버 인스턴스 메모리에 둔다: 서버리스라 인스턴스마다 따로 세지만, 한 사람이 짧은 시간에 몰아서 부르는 걸 막기엔 충분하다.
 * (확실한 전역 제한이 필요해지면 DB 표로 옮긴다)
 */
const hits = new Map<string, number[]>();
let sweepAt = 0;

export function hit(key: string, limit: number, windowMs: number): { ok: boolean; retrySec: number } {
  const now = Date.now();
  if (now - sweepAt > 60_000) {
    sweepAt = now;
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1]! > 24 * 3600_000) hits.delete(k);
  }
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return { ok: false, retrySec: Math.ceil((windowMs - (now - arr[0]!)) / 1000) };
  }
  arr.push(now);
  hits.set(key, arr);
  return { ok: true, retrySec: 0 };
}

export async function clientIp(): Promise<string> {
  try {
    const h = await headers();
    return (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim();
  } catch {
    return "unknown";
  }
}

/** 정해 둔 한도 (한 곳에서 바꿀 수 있게) */
export const LIMITS = {
  signupPerIpHour: 5,
  loginPerIp15m: 30,
  aiPerUserMin: 12,
  aiPerUserDay: 300,
  uploadPerUserMin: 60,
  xPerUserMin: 6,
  ocrPerUserMin: 6,
} as const;

/** 라우트용: 넘으면 429 응답을 돌려준다 */
export function limitResponse(key: string, limit: number, windowMs: number): Response | undefined {
  const r = hit(key, limit, windowMs);
  if (r.ok) return undefined;
  return Response.json({ ok: false, error: `너무 자주 요청했어요. ${r.retrySec}초 뒤에 다시 해 주세요.`, message: `너무 자주 요청했어요. ${r.retrySec}초 뒤에 다시 해 주세요.`, reason: "error" }, { status: 429, headers: { "Retry-After": String(r.retrySec) } });
}

/** AI 작업(크레딧 사용) 공통 제한: 분당·하루 */
export function aiAllowed(userId: string): boolean {
  return hit(`ai:m:${userId}`, LIMITS.aiPerUserMin, 60_000).ok && hit(`ai:d:${userId}`, LIMITS.aiPerUserDay, 24 * 3600_000).ok;
}
