import { content } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { feedCtx, ownKeys, imagesFor, hashtagsFor } from "@/lib/feed";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const modeOf = (v: unknown): content.PostMode => (v === "card" ? "card" : v === "carousel" ? "carousel" : "photo");
const posOf = (v: unknown): content.OverlayPos => (v === "top" || v === "center" ? v : "bottom");
/** 한 장 게시물은 후보 6장, 캐러셀은 게시할 사진 10장까지 */
const MAX_CANDIDATES = content.CAROUSEL_MAX;

/** 게시물(한 장) 문구·캡션 만들기: {planItemId, mode, experience, photoKeys} */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const mode = modeOf(b.mode);
  const experience = str(b.experience, 1500);
  const keys = ownKeys(b.photoKeys, user.id, item.id, MAX_CANDIDATES);
  if (content.isPhotoLike(mode) && !keys.length) return Response.json({ error: "사진을 먼저 올려 주세요" }, { status: 400 });
  const images = await imagesFor(keys, mode === "carousel" ? 10 : 6);
  const brief = briefFor(act, item, item.product ?? act.name.split(" ")[0] ?? "", experience);
  const tags = hashtagsFor(act, item);
  let review: content.ReviewIssue[] = [];
  const r = await withCredits(user.id, "content_draft", async (llm) => {
    const g = await content.postAI(llm, brief, mode, experience, tags, images);
    if (g.source !== "ai") return g;
    const rv = await content.reviewDraft(llm, {
      kind: "인스타 게시물 문구와 캡션",
      draft: `[사진 위 문구] ${g.value.headline}${g.value.sub ? ` / ${g.value.sub}` : ""}${g.value.body ? `\n[카드 본문] ${g.value.body}` : ""}\n[캡션]\n${g.value.caption}`,
      materials: experience,
      requirements: [`사진 위 문구 ${content.HEADLINE_MAX}자 이내`, "캡션 첫 줄에 핵심, 아래에 설명", "경험에 없는 사실·숫자 금지", "과장·광고 말투 금지"],
    });
    review = rv.issues;
    return { ...g, usage: { inputTokens: g.usage.inputTokens + rv.usage.inputTokens, outputTokens: g.usage.outputTokens + rv.usage.outputTokens } };
  }, () => ({ ...content.fallbackPost(brief, mode, experience, tags), question: "" }));
  const { question, why, caption, ...plan } = r.value;
  item.photo = { mode, photoKeys: keys, pick: plan.pick, headline: plan.headline, sub: plan.sub, body: plan.body, position: plan.position, themeId: item.photo?.themeId ?? "paper", at: new Date().toISOString() };
  item.idea = experience || item.idea;
  item.caption = caption;
  await repo.saveActivity(act);
  return Response.json({ ok: true, source: r.source, note: r.note, plan: { ...plan, caption }, why, question, checks: content.postChecks({ ...plan, caption }), review });
}

/** 고친 문구·만든 이미지 저장: {planItemId, mode, photoKeys, pick, headline, sub, body, position, themeId, imageKey, caption} */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const keys = ownKeys(b.photoKeys, user.id, item.id, MAX_CANDIDATES);
  const [imageKey] = ownKeys([b.imageKey], user.id, item.id, 1);
  const imageKeys = ownKeys(b.imageKeys, user.id, item.id, content.CAROUSEL_MAX);
  const pick = Number(b.pick);
  item.photo = {
    mode: modeOf(b.mode),
    photoKeys: keys,
    pick: Number.isInteger(pick) && pick >= 0 && pick < keys.length ? pick : 0,
    headline: str(b.headline, 40),
    sub: str(b.sub, 40),
    body: str(b.body, 200),
    position: posOf(b.position),
    themeId: content.CARD_THEMES.some((t) => t.id === b.themeId) ? String(b.themeId) : "paper",
    ...(imageKey ? { imageKey } : {}),
    ...(imageKeys.length ? { imageKeys } : {}),
    at: new Date().toISOString(),
  };
  if (typeof b.caption === "string") item.caption = str(b.caption, 2200);
  await repo.saveActivity(act);
  return Response.json({ ok: true });
}
