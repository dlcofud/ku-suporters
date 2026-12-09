import { content } from "@supportlab/core";
import { repo } from "@/lib/repo";
import { withCredits, briefFor } from "@/lib/aiwork";
import { getLLMFor, aiPipeline } from "@/lib/llm";
import { feedCtx } from "@/lib/feed";
import { findFormat } from "@/lib/reels";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function scenesFor(userId: string, planItemId: string): Promise<content.DirectionScene[]> {
  const scenes = (await repo.getScenes(userId, planItemId)) ?? [];
  return scenes.map((s) => ({ role: s.role, onScreenText: s.onScreenText, durationSec: s.durationSec, what: s.what }));
}

/** AI 편집 연출 받기: {planItemId} */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const scenes = await scenesFor(user.id, item.id);
  if (!scenes.length) return Response.json({ error: "촬영 가이드를 먼저 만들어 주세요" }, { status: 400 });
  const f = await findFormat(item.shoot?.format);
  const a = item.shoot?.analysis;
  const dctx: content.DirectionContext = {
    format: f ? { id: f.id, name: f.name, textStyle: f.textStyle, structure: f.structure } : undefined,
    analysis: a ? { pace: a.pace, textStyle: a.textStyle, mood: a.mood, color: a.palette?.[0], captionStyle: a.captionStyle, captionPos: a.captionPos, transitions: a.transitions, bpm: a.bpm, cutOnBeat: a.cutOnBeat, keep: a.keep } : undefined,
  };
  const brief = briefFor(act, item, item.product ?? act.name.split(" ")[0] ?? "", item.idea);
  // ③ 편집 연출 담당 (AI_EDIT_PROVIDER: claude 또는 openai)
  const r = await withCredits(user.id, "content_draft", () => content.directionAI(getLLMFor("edit"), brief, scenes, dctx), () => content.fallbackDirection(scenes, f?.id, brief.product, dctx.analysis?.color, dctx.analysis ?? {}));
  item.direction = r.value;
  if (item.shoot && r.source === "ai") item.shoot.by = { ...(item.shoot.by ?? {}), edit: aiPipeline().edit };
  await repo.saveActivity(act);
  return Response.json({ ok: true, source: r.source, note: r.note, direction: r.value });
}

/** 고친 연출 저장: {planItemId, direction} */
export async function PUT(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ctx = await feedCtx(str(b.planItemId, 40));
  if (ctx instanceof Response) return ctx;
  const { user, act, item } = ctx;
  const scenes = await scenesFor(user.id, item.id);
  item.direction = content.sanitizeDirection(b.direction, scenes);
  await repo.saveActivity(act);
  return Response.json({ ok: true, direction: item.direction });
}
