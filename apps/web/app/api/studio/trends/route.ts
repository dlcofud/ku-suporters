import { currentUser } from "@/lib/session";
import { getXTrends } from "@/lib/xtrends";

export const dynamic = "force-dynamic";

/** 요즘 말투·표현 (X 공식 검색, 하루 캐시). GET ?q=단어1,단어2 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ ok: false, reason: "error", message: "로그인이 필요해요" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const r = await getXTrends(q.split(","));
  return Response.json(r);
}
