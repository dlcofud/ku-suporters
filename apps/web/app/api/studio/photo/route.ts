import { content } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { feedCtx, ownKeys, imagesFor, hashtagsFor } from "@/lib/feed";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const styleOf = (v: unknown) => (content.PHOTO_STYLES.some((s) => s.id === v) ? v : "dump") as content.PhotoStyle;

/** 사진 순서 고르기 + 캡션: {planItemId, style, experience, photoKeys} */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const style = styleOf(b.style);
  const experience = str(b.experience, 1000);
  const keys = ownKeys(b.photoKeys, user.id, item.id, content.CAROUSEL_MAX);
  if (!keys.length) return Response.json({ error: "사진을 먼저 올려 주세요" }, { status: 400 });
  const images = await imagesFor(keys, content.CAROUSEL_MAX);
  const brief = briefFor(act, item, item.product ?? "", experience);
  const tags = hashtagsFor(act, item);
  const r = await withCredits(user.id, "content_draft", (llm) => content.photoPostAI(llm, brief, style, experience, tags, images), () => ({
    order: keys.map((_, i) => i),
    notes: [],
    caption: `${experience || "[여기에 내 경험 한 줄을 직접 써 주세요]"}\n\n${tags.map((t) => `#${t}`).join(" ")}`,
    question: [...experience].length < 6 ? "이 사진들을 찍을 때 어떤 일이 있었는지 한두 문장만 알려 주세요." : "",
  }));
  const ordered = r.value.order.map((i) => keys[i]!).filter(Boolean);
  item.photo = { photoKeys: ordered, style, at: new Date().toISOString() };
  item.idea = experience || item.idea;
  item.caption = r.value.caption;
  await repo.saveActivity(act);
  return Response.json({ ok: true, source: r.source, note: r.note, order: ordered, notes: r.value.notes, caption: r.value.caption, question: r.value.question });
}

/** 순서·캡션 저장: {planItemId, photoKeys, style, caption} */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  item.photo = { photoKeys: ownKeys(b.photoKeys, user.id, item.id, content.CAROUSEL_MAX), style: styleOf(b.style), at: new Date().toISOString() };
  if (typeof b.caption === "string") item.caption = str(b.caption, 2200);
  await repo.saveActivity(act);
  return Response.json({ ok: true });
}
