"use client";

import type * as content from "@supportlab/core/content/shared";
import { drawCover } from "@/lib/imageClient";

/** 카드뉴스 한 장 그리기 (1080×1350). 미리보기와 저장에 같은 함수를 쓴다 */

export const DISPLAY = "'Black Han Sans', 'Gothic A1', 'Apple SD Gothic Neo', sans-serif";
export const SANS = "'Gothic A1', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

let fontsReady: Promise<void> | undefined;
export function loadCardFonts(): Promise<void> {
  fontsReady ??= Promise.all([
    document.fonts.load(`400 80px ${DISPLAY}`, "카드뉴스"),
    document.fonts.load(`800 40px ${SANS}`, "카드뉴스"),
    document.fonts.load(`500 40px ${SANS}`, "카드뉴스"),
  ]).then(() => undefined, () => undefined);
  return fontsReady;
}

/** 한국어 줄바꿈: 띄어쓰기 기준으로 나누고, 한 단어가 너무 길면 글자 단위로 */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/).filter((w) => w !== "")) {
      const tryLine = line + word;
      if (ctx.measureText(tryLine).width <= maxW || !line.trim()) {
        if (ctx.measureText(tryLine).width <= maxW) {
          line = tryLine;
          continue;
        }
        // 단어 하나가 줄보다 길다 → 글자 단위
        for (const ch of word) {
          if (ctx.measureText(line + ch).width > maxW && line) {
            out.push(line.trimEnd());
            line = "";
          }
          line += ch;
        }
        continue;
      }
      out.push(line.trimEnd());
      line = word.trimStart();
    }
    out.push(line.trimEnd());
  }
  return out;
}

function fitLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number, font: (px: number) => string, start: number, min: number) {
  let px = start;
  let lines: string[] = [];
  for (; px >= min; px -= 4) {
    ctx.font = font(px);
    lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines) break;
  }
  return { px: Math.max(px, min), lines: lines.slice(0, maxLines + 2) };
}

export interface DrawOpts {
  theme: content.CardTheme;
  index: number;
  total: number;
  /** 배경 사진 (있으면) */
  photo?: HTMLImageElement;
  /** 계정 이름 (표지 아래) */
  handle?: string;
  /** 가운데 장 번호 (1부터) */
  pointNo?: number;
  /** 따라 하기형이면 STEP 1처럼 */
  stepLabel?: boolean;
}

/** 가운데 장 번호: 앞쪽 point 장 수 */
export const pointNoOf = (slides: content.CardSlide[], i: number) => (slides[i]?.role === "point" ? slides.slice(0, i + 1).filter((x) => x.role === "point").length : undefined);

export function drawCard(ctx: CanvasRenderingContext2D, s: content.CardSlide, o: DrawOpts) {
  const W = 1080;
  const H = 1350;
  const P = 96;
  const t = o.theme;
  const cover = o.index === 0;
  const dark = cover ? isDark(t.bg) : false;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  // 배경
  ctx.fillStyle = cover ? t.bg : t.bg2;
  ctx.fillRect(0, 0, W, H);
  let ink = cover && dark ? "#fff" : t.ink;
  let sub = cover && dark ? "rgba(255,255,255,.8)" : withAlpha(t.ink, 0.72);
  if (o.photo) {
    drawCover(ctx, o.photo, 0, 0, W, H);
    const g = ctx.createLinearGradient(0, H * 0.25, 0, H);
    g.addColorStop(0, "rgba(0,0,0,0.05)");
    g.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ink = "#fff";
    sub = "rgba(255,255,255,.88)";
  }
  // 밝은 강조색(노랑 등)은 밝은 본문 배경에서 안 보이니 글자색으로 바꾼다
  const accent = o.photo || (cover && dark) ? (t.accent === "#111111" ? "#fff" : t.accent) : !cover && !isDark(t.bg2) && luma(t.accent) > 170 ? t.ink : t.accent;

  // 쪽 표시
  ctx.font = `800 30px ${SANS}`;
  ctx.fillStyle = sub;
  ctx.textAlign = "right";
  ctx.fillText(`${o.index + 1} / ${o.total}`, W - P, P);
  ctx.textAlign = "left";

  if (cover) {
    // 큰 제목: 아래쪽 2/3 지점부터
    const f = fitLines(ctx, s.title || " ", W - P * 2, 4, (px) => `400 ${px}px ${DISPLAY}`, 128, 72);
    ctx.font = `400 ${f.px}px ${DISPLAY}`;
    const lh = f.px * 1.18;
    const blockH = lh * f.lines.length;
    let y = o.photo ? H - P - 140 - blockH + lh : H * 0.52 - blockH / 2 + lh;
    // 형광펜 밑줄
    ctx.fillStyle = accent;
    ctx.fillRect(P, y - lh - 28, 120, 14);
    ctx.fillStyle = ink;
    for (const l of f.lines) {
      ctx.fillText(l, P, y);
      y += lh;
    }
    if (s.body) {
      ctx.font = `700 40px ${SANS}`;
      ctx.fillStyle = sub;
      for (const l of wrap(ctx, s.body, W - P * 2).slice(0, 2)) {
        ctx.fillText(l, P, y + 12);
        y += 54;
      }
    }
    ctx.font = `800 32px ${SANS}`;
    ctx.fillStyle = sub;
    if (o.handle) ctx.fillText(o.handle, P, H - P + 10);
    ctx.textAlign = "right";
    ctx.fillText("넘겨 보기 →", W - P, H - P + 10);
    ctx.restore();
    return;
  }

  // 본문 장: 번호 → 제목 → 본문을 한 덩어리로 세로 가운데쯤에 둔다
  const centered = s.role === "cta";
  const badge = s.role === "point" && o.pointNo ? (o.stepLabel ? `STEP ${o.pointNo}` : String(o.pointNo).padStart(2, "0")) : "";
  const titleF = fitLines(ctx, s.title || " ", W - P * 2, 3, (px) => `400 ${px}px ${DISPLAY}`, centered ? 96 : 84, 56);
  const tlh = titleF.px * 1.22;
  const bodyF = s.body ? fitLines(ctx, s.body, W - P * 2, 9, (px) => `500 ${px}px ${SANS}`, 46, 34) : { px: 40, lines: [] as string[] };
  const blh = bodyF.px * 1.55;
  const bodyLines = bodyF.lines.slice(0, 11);
  const blockH = (badge ? 90 : 0) + tlh * titleF.lines.length + (bodyLines.length ? 36 + blh * bodyLines.length : 0);
  let y = Math.max(P + 90, (H - blockH) / 2 - 30);
  const x = centered ? W / 2 : P;
  ctx.textAlign = centered ? "center" : "left";
  if (badge) {
    ctx.font = `400 64px ${DISPLAY}`;
    ctx.fillStyle = accent;
    ctx.fillText(badge, x, y + 56);
    y += 90;
  }
  ctx.font = `400 ${titleF.px}px ${DISPLAY}`;
  ctx.fillStyle = ink;
  y += tlh * 0.82;
  for (const l of titleF.lines) {
    ctx.fillText(l, x, y);
    y += tlh;
  }
  if (bodyLines.length) {
    y += 36 - tlh + blh * 0.9;
    ctx.font = `500 ${bodyF.px}px ${SANS}`;
    for (const l of bodyLines) {
      if (l.startsWith("✓") && !centered) {
        ctx.fillStyle = accent;
        ctx.fillText("✓", x, y);
        ctx.fillStyle = sub;
        ctx.fillText(l.slice(1), x + ctx.measureText("✓").width, y);
      } else {
        ctx.fillStyle = sub;
        ctx.fillText(l, x, y);
      }
      y += blh;
    }
  }
  if (s.role === "cta") {
    ctx.font = `800 34px ${SANS}`;
    ctx.fillStyle = accent;
    ctx.fillText("저장 · 공유 · 팔로우", W / 2, H - P - 40);
  }
  ctx.restore();
}

function luma(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

function isDark(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

function withAlpha(hex: string, a: number) {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---------------- 게시물 한 장 ---------------- */

/** 사진 + 짧은 문구: 문구는 위·아래 가장자리에 작게 (이미지의 10~25%) — 가운데 큰 문구는 반응을 떨어뜨린다는 연구를 따름 */
export function drawPhotoPost(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement | undefined,
  o: { headline: string; sub: string; position: content.OverlayPos; accent: string; handle?: string },
) {
  const W = 1080;
  const H = 1350;
  const P = 80;
  ctx.save();
  ctx.fillStyle = "#222";
  ctx.fillRect(0, 0, W, H);
  if (photo) drawCover(ctx, photo, 0, 0, W, H);
  const head = fitLines(ctx, o.headline || " ", W - P * 2, 2, (px) => `400 ${px}px ${DISPLAY}`, 92, 60);
  const hlh = head.px * 1.18;
  ctx.font = `700 38px ${SANS}`;
  const subLines = o.sub ? wrap(ctx, o.sub, W - P * 2).slice(0, 2) : [];
  const blockH = hlh * head.lines.length + (subLines.length ? 20 + 50 * subLines.length : 0);
  let y: number;
  if (o.position === "center") {
    // 가운데: 반투명 상자 위에
    const boxH = blockH + 80;
    const top = (H - boxH) / 2;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(P / 2, top, W - P, boxH);
    y = top + 40 + hlh * 0.82;
  } else {
    const band = Math.max(blockH + P * 2.2, H * 0.3);
    const g = o.position === "top" ? ctx.createLinearGradient(0, 0, 0, band) : ctx.createLinearGradient(0, H, 0, H - band);
    g.addColorStop(0, "rgba(0,0,0,0.62)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    if (o.position === "top") ctx.fillRect(0, 0, W, band);
    else ctx.fillRect(0, H - band, W, band);
    y = o.position === "top" ? P + hlh * 0.82 : H - P - blockH + hlh * 0.82 - 10;
  }
  // 강조 막대
  ctx.fillStyle = o.accent;
  ctx.fillRect(P, y - hlh * 0.82 - 22, 90, 10);
  ctx.font = `400 ${head.px}px ${DISPLAY}`;
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(0,0,0,.35)";
  ctx.shadowBlur = 12;
  for (const l of head.lines) {
    ctx.fillText(l, P, y);
    y += hlh;
  }
  if (subLines.length) {
    y += 20 - hlh + 50;
    ctx.font = `700 38px ${SANS}`;
    ctx.fillStyle = "rgba(255,255,255,.92)";
    for (const l of subLines) {
      ctx.fillText(l, P, y);
      y += 50;
    }
  }
  if (o.handle) {
    ctx.shadowBlur = 8;
    ctx.font = `800 28px ${SANS}`;
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.textAlign = "right";
    ctx.fillText(o.handle, W - P, o.position === "top" ? H - P / 2 : P);
  }
  ctx.restore();
}

/** 카드 한 장: 제목 + 핵심 1~3줄 (넘기기 표시 없음) */
export function drawSingleCard(ctx: CanvasRenderingContext2D, o: { headline: string; body: string; theme: content.CardTheme; photo?: HTMLImageElement; handle?: string }) {
  const W = 1080;
  const H = 1350;
  const P = 100;
  const t = o.theme;
  ctx.save();
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  let ink = isDark(t.bg) ? "#fff" : t.ink;
  let sub = isDark(t.bg) ? "rgba(255,255,255,.82)" : withAlpha(t.ink, 0.75);
  if (o.photo) {
    drawCover(ctx, o.photo, 0, 0, W, H);
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.fillRect(0, 0, W, H);
    ink = "#fff";
    sub = "rgba(255,255,255,.9)";
  }
  const accent = t.accent === "#111111" && (o.photo || isDark(t.bg)) ? "#fff" : t.accent;
  const head = fitLines(ctx, o.headline || " ", W - P * 2, 3, (px) => `400 ${px}px ${DISPLAY}`, 110, 64);
  const hlh = head.px * 1.2;
  const body = o.body ? fitLines(ctx, o.body, W - P * 2, 5, (px) => `500 ${px}px ${SANS}`, 48, 36) : { px: 40, lines: [] as string[] };
  const blh = body.px * 1.55;
  const blockH = hlh * head.lines.length + (body.lines.length ? 50 + blh * body.lines.length : 0);
  let y = (H - blockH) / 2 + hlh * 0.82;
  ctx.fillStyle = accent;
  ctx.fillRect(P, y - hlh * 0.82 - 30, 120, 14);
  ctx.font = `400 ${head.px}px ${DISPLAY}`;
  ctx.fillStyle = ink;
  for (const l of head.lines) {
    ctx.fillText(l, P, y);
    y += hlh;
  }
  if (body.lines.length) {
    y += 50 - hlh + blh * 0.9;
    ctx.font = `500 ${body.px}px ${SANS}`;
    ctx.fillStyle = sub;
    for (const l of body.lines) {
      ctx.fillText(l, P, y);
      y += blh;
    }
  }
  if (o.handle) {
    ctx.font = `800 30px ${SANS}`;
    ctx.fillStyle = sub;
    ctx.fillText(o.handle, P, H - P + 20);
  }
  ctx.restore();
}
