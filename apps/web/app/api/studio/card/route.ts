import { content } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { feedCtx, ownKeys, imagesFor, hashtagsFor, withUrls } from "@/lib/feed";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 카드뉴스 문구 만들기: {planItemId, type, count, notes, themeId, photoKeys, product} */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const type = (content.CARD_TYPES.some((t) => t.id === b.type) ? b.type : "info") as content.CardType;
  const count = Math.max(content.CARD_MIN, Math.min(content.CAROUSEL_MAX, Number(b.count) || 7));
  const notes = str(b.notes, 2000);
  const themeId = content.CARD_THEMES.some((t) => t.id === b.themeId) ? String(b.themeId) : "paper";
  const product = str(b.product, 40) || item.product || act.name.split(" ")[0] || "";
  const photoKeys = ownKeys(b.photoKeys, user.id, item.id, content.CAROUSEL_MAX);
  const images = await imagesFor(photoKeys, 6);
  const brief = briefFor(act, item, product, item.idea);
  const req2: content.CardRequest = { type, count, notes, hashtags: hashtagsFor(act, item), photoCount: photoKeys.length, themeId };
  let review: content.ReviewIssue[] = [];
  const r = await withCredits(user.id, "content_draft", async (llm) => {
    const g = await content.cardDeckAI(llm, brief, req2, images);
    if (g.source !== "ai") return g;
    const rv = await content.reviewDraft(llm, {
      kind: "인스타 카드뉴스 문구",
      draft: g.value.slides.map((s, i) => `[${i + 1}장 · ${s.role}] ${s.title}\n${s.body}`).join("\n\n") + `\n\n[캡션]\n${g.value.caption}`,
      materials: notes,
      requirements: [`첫 장 제목 ${content.COVER_MAX}자 이내`, "한 장에 메시지 하나", "담을 내용에 없는 사실·숫자 금지", "과장·광고 말투 금지"],
    });
    review = rv.issues;
    return { ...g, usage: { inputTokens: g.usage.inputTokens + rv.usage.inputTokens, outputTokens: g.usage.outputTokens + rv.usage.outputTokens } };
  }, () => content.fallbackDeck(brief, type, count, notes, themeId));
  const deck = r.value;
  if (!deck.caption) deck.caption = `${item.title}\n\n${notes.split("\n")[0] ?? ""}\n\n${hashtagsFor(act, item).map((h) => `#${h}`).join(" ")}`.trim();
  item.card = { deck, notes, photoKeys, imageKeys: [], at: new Date().toISOString() };
  item.product = product || item.product;
  if (!item.caption) item.caption = deck.caption;
  await repo.saveActivity(act);
  return Response.json({ ok: true, source: r.source, note: r.note, deck, checks: content.cardChecks(deck), photos: withUrls(photoKeys), review });
}

/** 고친 문구·테마·만든 이미지 저장: {planItemId, deck, photoKeys, imageKeys} */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const d = (b.deck ?? {}) as Partial<content.CardDeck>;
  const slides = (Array.isArray(d.slides) ? d.slides : []).slice(0, content.CAROUSEL_MAX).map((s, i) => ({
    role: (["cover", "hook2", "point", "summary", "cta"].includes(String(s?.role)) ? s.role : i === 0 ? "cover" : "point") as content.SlideRole,
    title: str(s?.title, 80),
    body: str(s?.body, 300),
    ...(Number.isInteger(s?.photo) && (s.photo as number) >= 0 ? { photo: s.photo as number } : {}),
  }));
  if (!slides.length) return Response.json({ error: "장이 없어요" }, { status: 400 });
  const deck: content.CardDeck = {
    type: content.CARD_TYPES.some((t) => t.id === d.type) ? (d.type as content.CardType) : "info",
    themeId: content.CARD_THEMES.some((t) => t.id === d.themeId) ? String(d.themeId) : "paper",
    slides,
    caption: str(d.caption, 2200),
  };
  const photoKeys = ownKeys(b.photoKeys, user.id, item.id, content.CAROUSEL_MAX);
  const imageKeys = ownKeys(b.imageKeys, user.id, item.id, content.CAROUSEL_MAX);
  item.card = { deck, notes: item.card?.notes, photoKeys, imageKeys, at: new Date().toISOString() };
  if (deck.caption) item.caption = deck.caption;
  await repo.saveActivity(act);
  return Response.json({ ok: true, checks: content.cardChecks(deck) });
}
