import { limitResponse, LIMITS } from "@/lib/ratelimit";
import { currentUser, currentActivity } from "@/lib/session";
import { getXTrends, interestWords } from "@/lib/xtrends";

export const dynamic = "force-dynamic";

/** 요즘 말투·표현 (X 공식 검색, 하루 캐시). GET ?q=새내기 AI,신입생 AI */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ ok: false, reason: "error", message: "로그인이 필요해요" }, { status: 401 });
  const limited = limitResponse(`x:${user.id}`, LIMITS.xPerUserMin, 60_000);
  if (limited) return limited;
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const act = await currentActivity(user.id);
  // 쉼표 = 그중 하나, 띄어쓰기 = 모두 포함. 순서는 내 관심 단어와 겹치는 글부터
  const kit = act?.accountKit;
  const account = [kit?.lab?.brew?.word, kit?.lab?.brew?.identity, act?.name].filter(Boolean).join(" · ");
  const r = await getXTrends(q.split(","), interestWords(kit), account);
  return Response.json(r);
}
