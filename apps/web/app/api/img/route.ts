import { files } from "@/lib/repo";
import { verifyKey } from "@/lib/publicUrl";

export const dynamic = "force-dynamic";

/**
 * 카드뉴스·사진 게시물 이미지 제공 (미리보기 + 예약 게시 때 인스타 서버가 가져가는 주소).
 * 주소에 서명이 있어야 열린다. 리다이렉트 없이 바로 JPEG를 보낸다 (인스타가 리다이렉트를 따르지 않을 수 있어서).
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get("k") ?? "";
  const sig = u.searchParams.get("s") ?? "";
  if (!key.startsWith("posts/") || key.includes("..") || !verifyKey(key, sig)) return new Response("없음", { status: 404 });
  const buf = await files.read(key);
  if (!buf) return new Response("없음", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/jpeg", "Content-Length": String(buf.length), "Cache-Control": "private, max-age=3600" } });
}
