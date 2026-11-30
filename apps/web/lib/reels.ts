import { trends, type llm as L } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { getLLM, llmStatus } from "@/lib/llm";
import { rolesOf, requireUser } from "@/lib/session";
import type { User } from "@/lib/repo";

/** 릴스 형식 라이브러리는 팀과 관리자만 올리고 고친다 */
export async function canCurate(u: User | undefined): Promise<boolean> {
  const r = await rolesOf(u);
  return r.includes("admin") || r.includes("team");
}

export async function requireCurator(): Promise<User> {
  const u = await requireUser();
  if (!(await canCurate(u))) throw new Error("팀원만 할 수 있어요");
  return u;
}

/**
 * AI 라벨 두 번(A·B, 동시에) → 같으면 자동 통과 → 다르면 AI 판정 → 실패는 '사람 확인 필요'.
 * 장면 사진은 이 함수 안에서만 쓰고 저장하지 않는다.
 */
export async function labelEntry(e: trends.ReelEntry, images: L.LLMImage[]): Promise<trends.ReelEntry> {
  const llm = getLLM();
  const input: trends.ReelInput = { cuts: e.cuts, durationSec: e.durationSec, keywords: e.keywords, sourceUrl: e.sourceUrl };
  const at = () => new Date().toISOString();
  const err = (x: unknown) => (x instanceof Error ? x.message.slice(0, 160) : "알 수 없는 오류");
  if (llmStatus().mode === "demo") {
    return trends.finalizeReel({ ...e, a: { ok: false, error: "AI가 연결되지 않았어요", at: at() } });
  }
  const [a, b] = await Promise.allSettled([trends.labelReelWithLLM(llm, input, images), trends.labelReelWithLLM(llm, input, images)]);
  let next: trends.ReelEntry = {
    ...e,
    a: a.status === "fulfilled" ? { ok: true, at: at(), ...a.value } : { ok: false, error: `AI 라벨 A 실패: ${err(a.reason)}`, at: at() },
    b: b.status === "fulfilled" ? { ok: true, at: at(), ...b.value } : { ok: false, error: `AI 라벨 B 실패: ${err(b.reason)}`, at: at() },
  };
  next = trends.finalizeReel(next);
  if (next.status === "pending" && next.a?.ok && next.b?.ok) {
    try {
      next = trends.finalizeReel({ ...next, judge: { ok: true, at: at(), ...(await trends.judgeReelWithLLM(llm, input, next.a.label, next.b.label, images)) } });
    } catch (x) {
      console.error("[reels] 판정 실패", x);
      next = trends.finalizeReel({ ...next, judge: { ok: false, error: `AI 판정 실패: ${err(x)}`, at: at() } });
    }
  }
  return next;
}

/** 촬영 가이드에서 고를 수 있는 '요즘' 형식 (승인된 것, 최신순 12개) */
export async function libraryFormats(): Promise<trends.ReelFormat[]> {
  const list = await repo.listReelEntries().catch((x) => {
    console.error("[reels] 목록 실패", x);
    return [] as trends.ReelEntry[];
  });
  return list.map(trends.entryToFormat).filter((f): f is trends.ReelFormat => !!f).slice(0, 12);
}

/** 기본 형식 + 라이브러리에서 id로 찾기 */
export async function findFormat(id: string | undefined): Promise<trends.ReelFormat | undefined> {
  if (!id) return undefined;
  if (id.startsWith(trends.LIB_PREFIX)) {
    const e = await repo.getReelEntry(id.slice(trends.LIB_PREFIX.length));
    return e ? trends.entryToFormat(e) : undefined;
  }
  return trends.reelFormat(id);
}
