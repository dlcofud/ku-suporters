import { createHmac, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";

/**
 * 인스타 서버가 파일을 가져갈 공개 https 주소의 앞부분.
 * PUBLIC_BASE_URL → Vercel 운영 주소(VERCEL_PROJECT_PRODUCTION_URL) → 지금 요청의 호스트 순서로 찾는다.
 * (전에는 PUBLIC_BASE_URL이 없으면 데모 주소가 들어가 실제 게시가 실패했다)
 */
export async function publicBase(): Promise<string> {
  const env = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (env?.startsWith("https://")) return env;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host && !/^(localhost|127\.|\[::1\])/.test(host)) return `https://${host}`;
  } catch {
    /* 요청 밖(주기 작업)에서 부르면 headers()가 없다 */
  }
  return "https://demo.supportlab.local";
}

/** 주기 작업용: 요청 없이 알 수 있는 주소만 */
export function publicBaseNoRequest(): string | undefined {
  const env = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (env?.startsWith("https://")) return env;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return undefined;
}

const DEMO = "https://demo.supportlab.local";

/** 예전에 데모 주소로 저장된 예약을 실제 주소로 고친다 */
export function fixDemoUrls<T extends { mediaUrl: string; mediaUrls?: string[] }>(p: T, base: string | undefined): T {
  const fix = (u: string) => {
    let v = base && base !== DEMO && u.startsWith(DEMO) ? base + u.slice(DEMO.length) : u;
    // 서명 없이 저장된 편집 영상 주소에 서명을 붙인다 (영상 주소는 이제 주인이나 서명이 있어야 열림)
    const m = v.match(/\/api\/media\/([\w-]+)$/);
    if (m) v = `${v}?s=${signKey(`render:${m[1]}`)}`;
    return v;
  };
  const next = { ...p, mediaUrl: fix(p.mediaUrl), ...(p.mediaUrls ? { mediaUrls: p.mediaUrls.map(fix) } : {}) };
  return next.mediaUrl === p.mediaUrl && JSON.stringify(next.mediaUrls) === JSON.stringify(p.mediaUrls) ? p : next;
}

/* ---------------- 이미지 주소 서명 ---------------- */

function secret() {
  return process.env.MEDIA_SIGN_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "dev-only-secret";
}

export function signKey(key: string): string {
  return createHmac("sha256", secret()).update(key).digest("base64url").slice(0, 32);
}

export function verifyKey(key: string, sig: string): boolean {
  const a = Buffer.from(signKey(key));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 저장한 이미지를 보여 줄 주소 (서명 포함, 만료 없음 — 키가 추측 불가하고 서명이 있어야 열림) */
export function imgPath(key: string): string {
  return `/api/img?k=${encodeURIComponent(key)}&s=${signKey(key)}`;
}
