import type { llm, planner } from "@supportlab/core";
import { currentUser, currentActivity } from "./session";
import { files, newId, type Activity } from "./repo";
import { imgPath } from "./publicUrl";

/** 카드뉴스·사진 게시물·블로그 이미지 저장 위치 */
export const FEED_KINDS = ["card", "cardbg", "photo", "blog"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

export const feedPrefix = (userId: string, planItemId: string) => `posts/${userId}/${planItemId}/`;
export const feedKey = (userId: string, planItemId: string, kind: FeedKind, index: number) => `${feedPrefix(userId, planItemId)}${kind}/${String(index).padStart(2, "0")}_${newId("img")}.jpg`;

/** 내 것인 키만 남긴다 */
export function ownKeys(v: unknown, userId: string, planItemId: string, max = 20): string[] {
  const pre = feedPrefix(userId, planItemId);
  return (Array.isArray(v) ? v : []).filter((k): k is string => typeof k === "string" && k.startsWith(pre) && !k.includes("..")).slice(0, max);
}

export const withUrls = (keys: string[]) => keys.map((k) => ({ key: k, url: imgPath(k) }));

export interface FeedCtx {
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>;
  act: Activity;
  item: planner.PlanItem;
}

/** 라우트 공통: 로그인·활동·콘텐츠 찾기 */
export async function feedCtx(planItemId: string): Promise<FeedCtx | Response> {
  const user = await currentUser();
  if (!user) return Response.json({ error: "로그인이 필요해요" }, { status: 401 });
  const act = await currentActivity(user.id);
  const item = act?.plan?.items.find((i) => i.id === planItemId && i.kind === "content");
  if (!act || !item) return Response.json({ error: "콘텐츠를 찾지 못했어요" }, { status: 400 });
  return { user, act, item };
}

/** 저장한 사진을 AI에 보낼 모양으로 */
export async function imagesFor(keys: string[], max: number): Promise<llm.LLMImage[]> {
  const out: llm.LLMImage[] = [];
  for (const k of keys.slice(0, max)) {
    const b = await files.read(k);
    if (b && b.length < 4 * 1024 * 1024) out.push({ mediaType: "image/jpeg", data: b.toString("base64") });
  }
  return out;
}

export const hashtagsFor = (act: Activity, item: planner.PlanItem) => ["서포터즈", act.name.split(" ")[0] ?? "", item.product ?? "", "대학생"].filter((v, i, a) => v && a.indexOf(v) === i);
