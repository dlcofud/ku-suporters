"use client";

/** 브라우저 전용: 사진을 4:5(1080×1350) JPEG로 맞추고 서버에 올린다 */

export const W = 1080;
export const H = 1350;

export async function loadImage(src: string | Blob): Promise<HTMLImageElement> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
}

/** 이미지를 칸에 꽉 차게 그린다 (가운데 기준으로 잘라냄) */
export function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s;
  const sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

export function canvasToJpeg(c: HTMLCanvasElement, q = 0.9): Promise<Blob> {
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("이미지를 만들지 못했어요"))), "image/jpeg", q));
}

/** 사진 파일 → 1080×1350 JPEG (인스타 자동 게시는 4:5~1.91:1만 받아서 세로 사진은 4:5로 맞춘다) */
export async function photoToFeedJpeg(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  drawCover(ctx, img, 0, 0, W, H);
  return canvasToJpeg(c, 0.9);
}

export async function uploadJpeg(planItemId: string, kind: "card" | "cardbg" | "photo" | "blog", index: number, blob: Blob): Promise<{ key: string; url: string }> {
  const fd = new FormData();
  fd.set("planItemId", planItemId);
  fd.set("kind", kind);
  fd.set("index", String(index));
  fd.set("file", new File([blob], `${kind}_${index}.jpg`, { type: "image/jpeg" }));
  const r = await fetch("/api/studio/upload", { method: "POST", body: fd });
  const j = (await r.json().catch(() => ({}))) as { key?: string; url?: string; error?: string };
  if (!r.ok || !j.key || !j.url) throw new Error(j.error ?? "올리지 못했어요");
  return { key: j.key, url: j.url };
}

/** 블로그용: 긴 변 1600px 이하로 줄인 JPEG (비율 유지) */
export async function photoToBlogJpeg(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return canvasToJpeg(c, 0.88);
}

export async function postJson<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "잠시 후 다시 해 주세요");
  return j;
}
