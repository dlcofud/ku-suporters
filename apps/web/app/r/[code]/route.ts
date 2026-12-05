import { repo } from "@/lib/repo";
import { deviceOf, withUtm } from "@/lib/track";
import { hit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

/** 추적 링크: 클릭을 기록하고 목적지로 보낸다. IP·쿠키는 저장하지 않는다 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{4,12}$/.test(code)) return new Response("없는 링크예요", { status: 404 });
  const link = await repo.getTrackLink(code).catch(() => undefined);
  if (!link) return new Response("없는 링크예요", { status: 404 });
  const ua = req.headers.get("user-agent") ?? "";
  const device = deviceOf(ua);
  // 같은 곳에서 짧은 시간에 여러 번 누르면 한 번만 센다 (IP는 메모리에서만 잠깐 쓰고 저장하지 않음)
  const who = (req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim();
  if (device !== "bot" && hit(`click:${code}:${who}`, 1, 10 * 60_000).ok) {
    let ref: string | null = null;
    try {
      const r = req.headers.get("referer");
      ref = r ? new URL(r).host.replace(/^www\./, "").slice(0, 80) : null;
    } catch {
      ref = null;
    }
    await repo.addTrackClick(code, ref, device).catch((e) => console.error("[track] 기록 실패", e));
  }
  return new Response(null, { status: 302, headers: { Location: withUtm(link.target, { placement: link.placement, content: link.planItemId }), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer-when-downgrade" } });
}
