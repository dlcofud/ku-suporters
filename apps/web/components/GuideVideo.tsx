"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 촬영 가이드 영상: 장면마다 '어떤 구도로, 몇 초, 화면 자막은 어디에'를 짧은 움직이는 그림으로 보여 준다.
 * 실제 영상을 만들지 않고 브라우저 캔버스에 그려서 바로 재생한다 (서버 비용 0).
 * '영상으로 저장'을 누르면 같은 그림을 그대로 녹화해 파일로 받는다 (촬영할 때 옆에 띄워 두기).
 */

export interface GuideScene {
  index: number;
  durationSec: number;
  shot: "close_up" | "pov_hands" | "medium" | "wide" | "screen" | "selfie";
  shotLabel: string;
  what: string;
  onScreenText: string;
  how?: string;
  line?: string;
  angle?: "eye" | "top" | "low" | "side";
  move?: "still" | "push_in" | "pull_out" | "pan_left" | "pan_right" | "tilt_up" | "tilt_down" | "follow";
  /** 화면에 쓸 한글 이름 ("위에서 내려다보기 · 천천히 다가가기") */
  camLabel?: string;
}

const W = 540;
const H = 960;
const INK = "#1f2140";
const BG: Record<GuideScene["shot"], string> = {
  close_up: "#fff4c7",
  pov_hands: "#ffe3ea",
  medium: "#e3ecff",
  wide: "#dff5e6",
  screen: "#ece7ff",
  selfie: "#ffeede",
};
const FONT = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";
const ease = (x: number) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))) / 2;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/(\s+)/)) {
    const tryLine = line + word;
    if (ctx.measureText(tryLine).width <= maxW) {
      line = tryLine;
      continue;
    }
    if (line.trim()) out.push(line.trim());
    line = word.trimStart();
    // 한 단어가 너무 길면 글자 단위로 자른다
    while (ctx.measureText(line).width > maxW) {
      let k = line.length;
      while (k > 1 && ctx.measureText(line.slice(0, k)).width > maxW) k--;
      out.push(line.slice(0, k));
      line = line.slice(k);
    }
    if (out.length >= maxLines) break;
  }
  if (line.trim() && out.length < maxLines) out.push(line.trim());
  if (out.length > maxLines) out.length = maxLines;
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** 손 하나 (손바닥 + 손가락 네 개) */
function hand(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, flip = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip * s, s);
  ctx.fillStyle = "#f4c9a8";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4 / s;
  roundRect(ctx, -40, -10, 80, 90, 26);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    roundRect(ctx, -38 + i * 20, -60 + Math.abs(i - 1.5) * 8, 17, 60, 9);
    ctx.fill();
    ctx.stroke();
  }
  roundRect(ctx, 34, 0, 18, 46, 9);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** 구도 그림 (가운데 영역, t: 장면 안 진행 0~1) */
function drawShot(ctx: CanvasRenderingContext2D, shot: GuideScene["shot"], t: number) {
  const cx = W / 2;
  const cy = 470;
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  if (shot === "close_up") {
    // 물건에 다가가는 줌: 물건이 커지고 뷰파인더 모서리가 좁혀진다
    const s = 0.85 + 0.35 * ease(t);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, -90, -110, 180, 220, 28);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f7d64a";
    roundRect(ctx, -55, -60, 110, 60, 14);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    const g = 210 - 50 * ease(t);
    ctx.lineWidth = 7;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * g, cy + dy * (g - 40));
      ctx.lineTo(cx + dx * g, cy + dy * g);
      ctx.lineTo(cx + dx * (g - 40), cy + dy * g);
      ctx.stroke();
    }
  } else if (shot === "pov_hands") {
    // 1인칭: 아래에서 손이 들어와 물건을 집는다
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, cx - 80, cy - 70, 160, 120, 22);
    ctx.fill();
    ctx.stroke();
    const k = ease(t);
    hand(ctx, cx - 150 + 60 * k, cy + 200 - 140 * k, 1.1, 1);
    hand(ctx, cx + 150 - 60 * k, cy + 200 - 140 * k, 1.1, -1);
  } else if (shot === "medium") {
    // 상반신: 머리 + 어깨, 살짝 흔들림
    const sway = Math.sin(t * Math.PI * 2) * 8;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx + sway, cy - 90, 80, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 190 + sway, cy + 220);
    ctx.quadraticCurveTo(cx - 170 + sway, cy + 10, cx + sway, cy + 10);
    ctx.quadraticCurveTo(cx + 170 + sway, cy + 10, cx + 190 + sway, cy + 220);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (shot === "wide") {
    // 전체 공간: 방(창문 · 책상)을 천천히 옆으로 훑는다
    const pan = -60 + 120 * ease(t);
    ctx.save();
    ctx.translate(pan, 0);
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, cx - 230, cy - 200, 150, 170, 10);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 155, cy - 200);
    ctx.lineTo(cx - 155, cy - 30);
    ctx.moveTo(cx - 230, cy - 115);
    ctx.lineTo(cx - 80, cy - 115);
    ctx.stroke();
    ctx.fillStyle = "#c9a27a";
    roundRect(ctx, cx - 20, cy + 40, 260, 26, 6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy + 66);
    ctx.lineTo(cx, cy + 190);
    ctx.moveTo(cx + 220, cy + 66);
    ctx.lineTo(cx + 220, cy + 190);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(40, cy + 190);
    ctx.lineTo(W - 40, cy + 190);
    ctx.stroke();
  } else if (shot === "screen") {
    // 화면 녹화: 휴대폰 화면이 위로 스크롤된다
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, cx - 120, cy - 220, 240, 440, 34);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    roundRect(ctx, cx - 100, cy - 180, 200, 360, 12);
    ctx.clip();
    const off = (t * 220) % 70;
    ctx.fillStyle = "#c9c4f2";
    for (let i = -1; i < 7; i++) roundRect(ctx, cx - 90, cy - 170 + i * 70 - off, 180, 46, 10), ctx.fill();
    ctx.restore();
  } else {
    // 셀카: 얼굴 + 앞 카메라를 든 팔
    const bob = Math.sin(t * Math.PI * 2) * 6;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, cy - 20 + bob, 130, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(cx - 45, cy - 40 + bob, 10, 0, Math.PI * 2);
    ctx.arc(cx + 45, cy - 40 + bob, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy + 10 + bob, 40, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }
}

/** 카메라 움직임: 그림 전체를 움직여 '이렇게 움직이며 찍어요'를 보여 준다 */
function camTransform(ctx: CanvasRenderingContext2D, sc: GuideScene, t: number) {
  const k = ease(t);
  const cx = W / 2;
  const cy = 470;
  ctx.translate(cx, cy);
  const m = sc.move ?? "still";
  if (m === "push_in") ctx.scale(1 + 0.25 * k, 1 + 0.25 * k);
  if (m === "pull_out") ctx.scale(1.25 - 0.25 * k, 1.25 - 0.25 * k);
  if (m === "pan_left") ctx.translate(70 - 140 * k, 0);
  if (m === "pan_right") ctx.translate(-70 + 140 * k, 0);
  if (m === "tilt_up") ctx.translate(0, -60 + 120 * k);
  if (m === "tilt_down") ctx.translate(0, 60 - 120 * k);
  if (m === "follow") ctx.translate(Math.sin(t * Math.PI * 2) * 40, 0);
  // 높이: 위에서는 납작하게(내려다본 모양), 아래에서는 위가 좁게, 옆에서는 비스듬히
  if (sc.angle === "top" && sc.shot !== "pov_hands" && sc.shot !== "screen") ctx.scale(1, 0.75);
  if (sc.angle === "low") ctx.transform(1, 0, 0, 1.08, 0, 0), ctx.transform(1, 0, -0.05, 1, 0, 0);
  if (sc.angle === "side") ctx.transform(1, 0.12, 0, 1, 0, 0);
  ctx.translate(-cx, -cy);
}

/** 오른쪽 아래 작은 그림: 카메라가 피사체의 어디에 있는지 + 움직임 화살표 */
function camInset(ctx: CanvasRenderingContext2D, sc: GuideScene, t: number) {
  const x0 = 384;
  const y0 = 560;
  const w = 132;
  const h = 120;
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  roundRect(ctx, x0, y0, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();
  const sx = x0 + w / 2;
  const sy = y0 + h / 2 + 8;
  // 피사체
  ctx.fillStyle = "#f7d64a";
  ctx.beginPath();
  ctx.arc(sx, sy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 카메라 위치
  const pos = sc.angle === "top" ? [sx, y0 + 18] : sc.angle === "low" ? [sx - 34, y0 + h - 14] : sc.angle === "side" ? [x0 + w - 20, sy] : [x0 + 22, sy];
  const [px, py] = pos as [number, number];
  ctx.fillStyle = INK;
  roundRect(ctx, px - 12, py - 8, 24, 16, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.setLineDash([4, 4]);
  ctx.moveTo(px, py);
  ctx.lineTo(sx, sy);
  ctx.stroke();
  ctx.setLineDash([]);
  // 움직임 화살표
  const m = sc.move ?? "still";
  if (m !== "still") {
    const p = (t * 1.5) % 1;
    ctx.strokeStyle = "#d6336c";
    ctx.lineWidth = 4;
    const ax = (dx: number, dy: number) => {
      const bx = px + dx * 26 * p;
      const by = py + dy * 26 * p;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(bx, by);
      ctx.stroke();
    };
    const toS = [(sx - px) / Math.hypot(sx - px, sy - py), (sy - py) / Math.hypot(sx - px, sy - py)] as const;
    if (m === "push_in") ax(toS[0], toS[1]);
    if (m === "pull_out") ax(-toS[0], -toS[1]);
    if (m === "pan_left") ax(-1, 0);
    if (m === "pan_right" || m === "follow") ax(1, 0);
    if (m === "tilt_up") ax(0, -1);
    if (m === "tilt_down") ax(0, 1);
  }
}

/** 한 장면의 한 순간을 그린다 */
export function drawFrame(ctx: CanvasRenderingContext2D, scenes: GuideScene[], i: number, t: number, sceneT: number) {
  const sc = scenes[i]!;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = BG[sc.shot];
  ctx.fillRect(0, 0, W, H);

  // 위: 장면 번호 · 구도 · 길이
  ctx.font = `800 28px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.textBaseline = "top";
  ctx.fillText(`#${sc.index} ${sc.shotLabel}`, 32, 34);
  const left = Math.max(0, sc.durationSec * (1 - t));
  ctx.font = `900 56px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(left.toFixed(1), W - 32, 24);
  ctx.textAlign = "left";

  // 화면 자막 (실제 릴스에 들어갈 자리와 모양)
  if (sc.onScreenText) {
    ctx.font = `900 40px ${FONT}`;
    const lines = wrap(ctx, sc.onScreenText, W - 120, 2);
    const boxH = lines.length * 52 + 28;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, 44, 120, W - 88, boxH, 16);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    lines.forEach((l, k) => ctx.fillText(l, W / 2, 136 + k * 52));
    ctx.textAlign = "left";
  }

  ctx.save();
  camTransform(ctx, sc, t);
  drawShot(ctx, sc.shot, sc.move === "push_in" && sc.shot === "close_up" ? Math.min(1, t * 0.6) : t);
  ctx.restore();
  camInset(ctx, sc, t);
  if (sc.camLabel) {
    ctx.font = `800 22px ${FONT}`;
    const tw = Math.min(340, ctx.measureText(`📷 ${sc.camLabel}`).width + 24);
    ctx.fillStyle = INK;
    roundRect(ctx, 24, 640, tw, 40, 20);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(wrap(ctx, `📷 ${sc.camLabel}`, 316, 1)[0] ?? "", 36, 648);
  }

  // 아래: 찍을 것 · 찍는 법 · 대사
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  roundRect(ctx, 24, 700, W - 48, 200, 18);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = `800 30px ${FONT}`;
  const what = wrap(ctx, sc.what, W - 96, 2);
  what.forEach((l, k) => ctx.fillText(l, 48, 720 + k * 40));
  ctx.font = `500 24px ${FONT}`;
  const extra = [sc.how ? `${sc.how}` : "", sc.line ? `💬 “${sc.line}”` : ""].filter(Boolean).join("  ");
  wrap(ctx, extra, W - 96, 2).forEach((l, k) => ctx.fillText(l, 48, 720 + what.length * 40 + 8 + k * 32));

  // 맨 아래: 전체 장면 진행 막대
  const total = scenes.reduce((s, x) => s + x.durationSec, 0) || 1;
  let x = 24;
  const bw = W - 48;
  scenes.forEach((s, k) => {
    const w = (s.durationSec / total) * bw - 4;
    ctx.fillStyle = "rgba(31,33,64,0.18)";
    roundRect(ctx, x, 924, w, 12, 6);
    ctx.fill();
    const fill = k < i ? 1 : k === i ? sceneT : 0;
    if (fill > 0) {
      ctx.fillStyle = INK;
      roundRect(ctx, x, 924, Math.max(6, w * fill), 12, 6);
      ctx.fill();
    }
    x += w + 4;
  });
}

export { W as GUIDE_W, H as GUIDE_H };

export function GuideVideo({ scenes, children }: { scenes: GuideScene[]; children?: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const [playing, setPlaying] = useState<"all" | number | null>(null);
  const [cur, setCur] = useState(0);
  const [rec, setRec] = useState(false);
  const total = scenes.reduce((s, x) => s + x.durationSec, 0);

  const paint = useCallback(
    (i: number, t: number) => {
      const ctx = ref.current?.getContext("2d");
      if (ctx && scenes[i]) drawFrame(ctx, scenes, i, t, t);
    },
    [scenes],
  );

  useEffect(() => {
    paint(0, 0);
    return () => cancelAnimationFrame(raf.current);
  }, [paint]);

  /** 재생: 전체(장면 순서대로 실제 길이) 또는 한 장면 반복 */
  const play = useCallback(
    (what: "all" | number, onEnd?: () => void) => {
      cancelAnimationFrame(raf.current);
      setPlaying(what);
      const start = performance.now();
      const starts = scenes.reduce<number[]>((a, s, k) => [...a, (a[k - 1] ?? 0) + (k ? scenes[k - 1]!.durationSec : 0)], []);
      const step = (now: number) => {
        const sec = (now - start) / 1000;
        if (what === "all") {
          if (sec >= total) {
            paint(scenes.length - 1, 1);
            setPlaying(null);
            onEnd?.();
            return;
          }
          let i = scenes.length - 1;
          while (i > 0 && starts[i]! > sec) i--;
          setCur(i);
          paint(i, (sec - starts[i]!) / scenes[i]!.durationSec);
        } else {
          const d = scenes[what]!.durationSec;
          setCur(what);
          paint(what, (sec % (d + 0.6)) / d); // 0.6초 쉬고 반복
        }
        raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    },
    [paint, scenes, total],
  );

  const stop = () => {
    cancelAnimationFrame(raf.current);
    setPlaying(null);
  };

  /** 전체 가이드를 그대로 녹화해 파일로 (휴대폰 옆에 띄워 두고 따라 찍기) */
  function save() {
    const c = ref.current;
    if (!c || typeof MediaRecorder === "undefined") return;
    const type = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return;
    const chunks: Blob[] = [];
    const mr = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 2_500_000 });
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `촬영가이드.${type.includes("mp4") ? "mp4" : "webm"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setRec(false);
    };
    setRec(true);
    mr.start();
    play("all", () => setTimeout(() => mr.stop(), 300));
  }

  // 서버에서는 알 수 없으니 화면이 뜬 뒤에 정한다 (렌더 중에 window를 보면 서버·브라우저 화면이 달라 hydration 오류)
  const [canSave, setCanSave] = useState(false);
  useEffect(() => setCanSave(typeof MediaRecorder !== "undefined" && !!HTMLCanvasElement.prototype.captureStream), []);

  return (
    <div className="guidev">
      <canvas ref={ref} width={W} height={H} className="guidev-canvas" aria-label={`촬영 가이드 영상 · 장면 ${scenes.length}개 · ${total}초`} />
      <div className="grid" style={{ gap: 8, alignContent: "start" }}>
        <b>가이드 영상</b>
        <span className="small muted">장면마다 구도 · 길이 · 자막 자리를 움직이는 그림으로 보여 줘요. 이대로 따라 찍으면 편집할 때 컷이 딱 맞아요.</span>
        <div className="row" style={{ gap: 6 }}>
          {playing === null ? (
            <button type="button" className="btn pri sm" onClick={() => play("all")} disabled={rec}>▶ 전체 재생 ({total}초)</button>
          ) : (
            <button type="button" className="btn sm" onClick={stop} disabled={rec}>■ 멈추기</button>
          )}
          {canSave && (
            <button type="button" className="btn sm" onClick={save} disabled={rec || playing !== null} title="휴대폰에 받아 두고 촬영할 때 옆에 띄워 보세요">
              {rec ? "녹화 중…" : "영상으로 저장"}
            </button>
          )}
        </div>
        {children}
        <div className="guidev-list" role="list">
          {scenes.map((s, k) => (
            <button
              key={s.index}
              type="button"
              role="listitem"
              className={`guidev-item${cur === k ? " on" : ""}`}
              onClick={() => (playing === k ? stop() : play(k))}
              disabled={rec}
              aria-pressed={playing === k}
            >
              <b>#{s.index}</b> {s.shotLabel} · {s.durationSec}초
              <span className="small muted">{playing === k ? "반복 재생 중 · 누르면 멈춤" : s.what}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
