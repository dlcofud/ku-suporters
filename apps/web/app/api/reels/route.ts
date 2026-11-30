import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeReferenceVideo } from "@supportlab/core/content/node";
import { trends } from "@supportlab/core";
import { currentUser } from "@/lib/session";
import { files, newId, repo } from "@/lib/repo";
import { ffmpegPath } from "@/lib/ffmpeg";
import { canCurate, labelEntry } from "@/lib/reels";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * 팀이 올린 릴스 화면 녹화 → 컷 길이·장면 사진 → AI 형식 라벨(두 번) → 자동 검수.
 * JSON { storageKey, link, keywords }. 영상과 장면 사진은 끝나면 지운다.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!(await canCurate(user))) return Response.json({ error: "팀원만 올릴 수 있어요" }, { status: 403 });
  let body: { storageKey?: string; link?: string; keywords?: string } = {};
  let storageKey = "";
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    // 메모리 저장소(로컬)일 때: 파일을 직접 받는다
    const fd = await req.formData();
    const f = fd.get("video");
    if (!(f instanceof File) || f.size > 200 * 1024 * 1024) return Response.json({ error: "영상 파일(200MB 이하)을 골라 주세요" }, { status: 400 });
    storageKey = `reels/${user!.id}/${newId("rv")}.mp4`;
    await files.put(storageKey, Buffer.from(await f.arrayBuffer()), f.type || "video/mp4");
    body = { link: String(fd.get("link") ?? ""), keywords: String(fd.get("keywords") ?? "") };
  } else {
    body = (await req.json().catch(() => ({}))) as typeof body;
    storageKey = String(body.storageKey ?? "");
  }
  if (!storageKey.startsWith(`reels/${user!.id}/`)) return Response.json({ error: "잘못된 파일 경로예요" }, { status: 400 });
  const link = String(body.link ?? "").trim();
  const sourceUrl = /^https?:\/\/\S+$/.test(link) ? link.slice(0, 300) : undefined;
  const keywords = String(body.keywords ?? "").split(/[,\n]/).map((k) => k.trim().slice(0, 20)).filter(Boolean).slice(0, 5);
  const work = await mkdtemp(join(tmpdir(), "reel-"));
  try {
    const local = await files.toLocal(storageKey);
    const r = await analyzeReferenceVideo(local, { workDir: work, ffmpegPath: ffmpegPath(), maxFrames: 10, maxSec: 90 });
    if (r.cuts.length < 2) return Response.json({ error: "컷이 너무 적어요. 릴스를 처음부터 끝까지 녹화했는지 확인해 주세요." }, { status: 400 });
    const images = await Promise.all(r.frames.slice(0, 10).map(async (f) => ({ mediaType: "image/jpeg" as const, data: (await readFile(f)).toString("base64") })));
    let entry: trends.ReelEntry = {
      id: newId("reel"),
      status: "pending",
      sourceUrl,
      keywords,
      cuts: trends.groupCuts(r.cuts),
      durationSec: Math.round(r.durationSec * 10) / 10,
      createdBy: user!.id,
      createdAt: new Date().toISOString(),
    };
    await repo.saveReelEntry(entry);
    entry = await labelEntry(entry, images);
    await repo.saveReelEntry(entry);
    return Response.json({ ok: true, id: entry.id, status: entry.status, via: entry.via, name: entry.final?.name });
  } catch (e) {
    console.error("[reels] 분석 실패", e);
    return Response.json({ error: "영상을 읽지 못했어요. 화면 녹화 파일(mp4·mov)인지 확인해 주세요." }, { status: 400 });
  } finally {
    await files.remove(storageKey).catch(() => undefined);
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
