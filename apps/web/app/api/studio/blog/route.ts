import { content } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { feedCtx, ownKeys, imagesFor } from "@/lib/feed";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function missionOf(v: unknown, fallbackAd: string): content.BlogMission {
  const m = (v ?? {}) as Record<string, unknown>;
  const num = (x: unknown, d: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number(x) || d));
  return {
    keyword: str(m.keyword, 40),
    keywordTimes: num(m.keywordTimes, content.BLOG_DEFAULT.keywordTimes, 1, 10),
    minChars: num(m.minChars, content.BLOG_DEFAULT.minChars, 300, 5000),
    minPhotos: num(m.minPhotos, content.BLOG_DEFAULT.minPhotos, 0, 30),
    adLine: str(m.adLine, 200) || fallbackAd,
  };
}

/** 원고 쓰기: {planItemId, mission, experience, guide, photoKeys} */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const brand = act.name.split(" ")[0] ?? "";
  const m = missionOf(b.mission, content.defaultAdLine(act.name, brand));
  const experience = str(b.experience, 3000);
  const guide = str(b.guide, 2000);
  const keys = ownKeys(b.photoKeys, user.id, item.id, 30);
  const images = await imagesFor(keys, 8);
  const brief = briefFor(act, item, item.product ?? m.keyword, experience);
  const r = await withCredits(user.id, "content_draft", (llm) => content.blogAI(llm, brief, m, experience, guide, images, keys.length), () => ({ ...content.fallbackBlog(brief, m, experience, keys.length), question: "" }));
  const { question, ...draft } = r.value;
  item.blog = { draft, mission: m, photoKeys: keys, at: new Date().toISOString() };
  item.idea = experience || item.idea;
  await repo.saveActivity(act);
  return Response.json({ ok: true, source: r.source, note: r.note, question, draft, mission: m, checks: content.blogChecks(draft, m, keys.length) });
}

/** 고친 원고 저장: {planItemId, draft, mission, photoKeys} */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const m = missionOf(b.mission, item.blog?.mission.adLine ?? content.defaultAdLine(act.name, act.name.split(" ")[0] ?? ""));
  const keys = ownKeys(b.photoKeys, user.id, item.id, 30);
  const d = (b.draft ?? {}) as Partial<content.BlogDraft>;
  const draft: content.BlogDraft = {
    title: str(d.title, 80),
    adLine: m.adLine,
    intro: str(d.intro, 1500),
    sections: (Array.isArray(d.sections) ? d.sections : []).slice(0, 10).map((s) => ({
      heading: str(s?.heading, 40),
      body: str(s?.body, 3000),
      photos: (Array.isArray(s?.photos) ? s.photos : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < keys.length),
    })),
    outro: str(d.outro, 1000),
    tags: (Array.isArray(d.tags) ? d.tags : []).map((t) => str(t, 30)).filter(Boolean).slice(0, 15),
  };
  item.blog = { draft, mission: m, photoKeys: keys, at: new Date().toISOString() };
  await repo.saveActivity(act);
  return Response.json({ ok: true, checks: content.blogChecks(draft, m, keys.length) });
}
