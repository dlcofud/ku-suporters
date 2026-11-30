import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { files } from "@/lib/repo";
import { feedCtx, feedKey, FEED_KINDS, type FeedKind } from "@/lib/feed";
import { imgPath } from "@/lib/publicUrl";

export const dynamic = "force-dynamic";

/** 카드뉴스 장·사진을 올린다. 브라우저에서 1080×1350 이하 JPEG로 줄여서 보낸다 (한 장 수백 KB) */
export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  if (!fd) return Response.json({ error: "파일을 받지 못했어요" }, { status: 400 });
  const ctx = await feedCtx(String(fd.get("planItemId") ?? ""));
  if (ctx instanceof Response) return ctx;
  const limited = limitResponse(`up:${ctx.user.id}`, LIMITS.uploadPerUserMin, 60_000);
  if (limited) return limited;
  const kind = String(fd.get("kind") ?? "") as FeedKind;
  const index = Math.max(0, Math.min(30, Number(fd.get("index")) || 0));
  const f = fd.get("file");
  if (!FEED_KINDS.includes(kind) || !(f instanceof File) || !f.size) return Response.json({ error: "파일을 받지 못했어요" }, { status: 400 });
  if (f.size > 3 * 1024 * 1024) return Response.json({ error: "이미지가 너무 커요 (3MB까지)" }, { status: 400 });
  if (f.type !== "image/jpeg") return Response.json({ error: "JPEG만 받아요" }, { status: 400 });
  const key = feedKey(ctx.user.id, ctx.item.id, kind, index);
  await files.put(key, Buffer.from(await f.arrayBuffer()), "image/jpeg");
  return Response.json({ key, url: imgPath(key) });
}
