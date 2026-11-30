"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { drawFrame, GUIDE_H, GUIDE_W, type GuideScene } from "@/components/GuideVideo";
import { registerClipAction, signClipUploadAction, uploadClipDirectAction } from "@/lib/actions";

/**
 * 촬영 모드: 휴대폰 카메라 화면 위에 그 장면의 가이드(구도 · 자막 자리 · 카메라 움직임 · 남은 초)를 띄우고,
 * 장면 길이만큼 찍으면 바로 그 장면 영상으로 올린다.
 */
type Phase = "ready" | "count" | "rec" | "review" | "upload";

export function ShootMode({ planItemId, scenes, done }: { planItemId: string; scenes: GuideScene[]; done: number[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(() => Math.max(0, scenes.findIndex((s) => !done.includes(s.index))));
  const [phase, setPhase] = useState<Phase>("ready");
  const [count, setCount] = useState(3);
  const [err, setErr] = useState("");
  const [blob, setBlob] = useState<{ url: string; data: Blob; type: string }>();
  const [front, setFront] = useState(false);
  const [uploaded, setUploaded] = useState<number[]>(done);
  const video = useRef<HTMLVideoElement>(null);
  const guide = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const raf = useRef(0);
  const t0 = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const sc = scenes[i]!;
  const recSec = sc.durationSec + 1; // 앞뒤로 조금 여유 (편집 때 좋은 부분만 쓴다)

  const stopStream = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  /** 셀카 장면은 앞 카메라, 나머지는 뒤 카메라 */
  const startCam = useCallback(async (useFront: boolean) => {
    setErr("");
    stopStream();
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: useFront ? "user" : "environment", width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: true,
      });
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
      }
    } catch {
      setErr("카메라를 열 수 없어요. 브라우저 설정에서 카메라 · 마이크 권한을 허용해 주세요. (https 주소에서만 열려요)");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const f = sc.shot === "selfie";
    setFront(f);
    void startCam(f);
    return () => stopStream();
  }, [open, i, sc.shot, startCam]);

  // 찍은 영상 확인 뒤 다시 카메라 화면으로 오면 카메라를 다시 붙인다
  useEffect(() => {
    const v = video.current;
    if (open && phase === "ready" && v && stream.current && v.srcObject !== stream.current) {
      v.srcObject = stream.current;
      void v.play().catch(() => undefined);
    }
  }, [open, phase]);

  // 가이드 그림: 이 장면만 계속 돌리고, 찍는 중에는 실제 경과 시간에 맞춘다
  useEffect(() => {
    if (!open) return;
    const ctx = guide.current?.getContext("2d");
    if (!ctx) return;
    const start = performance.now();
    const step = (now: number) => {
      const d = sc.durationSec;
      const t = phase === "rec" ? Math.min(1, (now - t0.current) / 1000 / d) : ((now - start) / 1000 % (d + 0.6)) / d;
      drawFrame(ctx, scenes, i, Math.min(1, t), Math.min(1, t));
      if (phase === "rec") setElapsed((now - t0.current) / 1000);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [open, i, phase, sc.durationSec, scenes]);

  function record() {
    const s = stream.current;
    if (!s || typeof MediaRecorder === "undefined") return setErr("이 브라우저는 녹화를 지원하지 않아요. 카메라 앱으로 찍어 올려 주세요.");
    const type = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    setPhase("count");
    let n = 3;
    setCount(n);
    const iv = setInterval(() => {
      n -= 1;
      setCount(n);
      if (n > 0) return;
      clearInterval(iv);
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(s, type ? { mimeType: type, videoBitsPerSecond: 6_000_000 } : undefined);
      rec.current = mr;
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        const mt = mr.mimeType || type || "video/webm";
        const data = new Blob(chunks, { type: mt });
        setBlob({ url: URL.createObjectURL(data), data, type: mt });
        setPhase("review");
      };
      t0.current = performance.now();
      setElapsed(0);
      mr.start(250);
      setPhase("rec");
      setTimeout(() => mr.state !== "inactive" && mr.stop(), recSec * 1000);
    }, 800);
  }

  function retake() {
    if (blob) URL.revokeObjectURL(blob.url);
    setBlob(undefined);
    setPhase("ready");
  }

  async function useClip() {
    if (!blob) return;
    setPhase("upload");
    setErr("");
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const file = new File([blob.data], `scene${sc.index}.${ext}`, { type: blob.type });
    try {
      const signed = await signClipUploadAction(planItemId, sc.index, file.name).catch(() => null);
      if (signed) {
        const body = new FormData();
        body.append("cacheControl", "3600");
        body.append("", file);
        const res = await fetch(signed.signedUrl, { method: "PUT", body, headers: { "x-upsert": "true" } });
        if (!res.ok) throw new Error(`업로드 실패 (${res.status})`);
        await registerClipAction(planItemId, sc.index, signed.storageKey);
      } else {
        const fd = new FormData();
        fd.set("planItemId", planItemId);
        fd.set("sceneIndex", String(sc.index));
        fd.set("video", file);
        await uploadClipDirectAction(fd);
      }
      URL.revokeObjectURL(blob.url);
      setBlob(undefined);
      const up = [...new Set([...uploaded, sc.index])];
      setUploaded(up);
      const next = scenes.findIndex((s, k) => k > i && !up.includes(s.index));
      if (next >= 0) setI(next);
      setPhase("ready");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "올리지 못했어요");
      setPhase("review");
    }
  }

  function close() {
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
    stopStream();
    setOpen(false);
    setPhase("ready");
    router.refresh();
  }

  const allDone = scenes.every((s) => uploaded.includes(s.index));

  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>
        🎥 촬영 모드로 찍기 {uploaded.length > 0 && `(${uploaded.length}/${scenes.length})`}
      </button>
      {open && (
        <div className="shootmode" role="dialog" aria-modal="true" aria-label="촬영 모드">
          <div className="sm-stage">
            {phase === "review" || phase === "upload" ? (
              <video className="sm-video" src={blob?.url} controls playsInline autoPlay loop />
            ) : (
              <video ref={video} className={`sm-video${front ? " mirror" : ""}`} playsInline muted autoPlay />
            )}
            {(phase === "ready" || phase === "count" || phase === "rec") && (
              <>
                <div className="sm-thirds" aria-hidden="true" />
                {sc.onScreenText && <div className="sm-sub" aria-hidden="true">{sc.onScreenText}</div>}
                <canvas ref={guide} width={GUIDE_W} height={GUIDE_H} className="sm-guide" aria-label="이 장면 가이드" />
              </>
            )}
            <div className="sm-top">
              <b>#{sc.index} {sc.shotLabel} · {sc.durationSec}초</b>
              {sc.camLabel && <span>📷 {sc.camLabel}</span>}
            </div>
            {phase === "count" && <div className="sm-count">{count}</div>}
            {phase === "rec" && (
              <div className="sm-rec">
                ● {Math.max(0, recSec - elapsed).toFixed(1)}
                <i style={{ width: `${Math.min(100, (elapsed / recSec) * 100)}%` }} />
              </div>
            )}
            <div className="sm-what">{sc.what}{sc.line ? ` · 💬 “${sc.line}”` : ""}</div>
          </div>
          <div className="sm-bar">
            <button type="button" className="btn sm" onClick={close}>닫기</button>
            <div className="sm-dots" role="tablist" aria-label="장면" hidden={phase === "review" || phase === "upload"}>
              {scenes.map((s, k) => (
                <button key={s.index} type="button" role="tab" aria-selected={k === i} className={`sm-dot${k === i ? " on" : ""}${uploaded.includes(s.index) ? " ok" : ""}`} onClick={() => { retake(); setI(k); }} disabled={phase === "rec" || phase === "count" || phase === "upload"}>
                  {s.index}
                </button>
              ))}
            </div>
            {phase === "ready" && (
              <>
                <button type="button" className="btn sm" onClick={() => { const f = !front; setFront(f); void startCam(f); }} aria-label="카메라 앞뒤 바꾸기">⟲</button>
                <button type="button" className="sm-shutter" onClick={record} aria-label={`${sc.index}번 장면 ${recSec}초 찍기`} />
              </>
            )}
            {phase === "review" && (
              <>
                <span style={{ flex: 1 }} className="small">#{sc.index} 확인</span>
                <button type="button" className="btn sm" onClick={retake}>다시 찍기</button>
                <button type="button" className="btn pri sm" onClick={() => void useClip()}>이 장면 쓰기</button>
              </>
            )}
            {phase === "upload" && <span className="small">올리는 중…</span>}
          </div>
          {err && <p className="sm-err" role="alert">{err}</p>}
          {allDone && phase === "ready" && <p className="sm-done" role="status">모든 장면을 찍었어요! 닫고 ③ 편집으로 넘어가세요.</p>}
        </div>
      )}
    </>
  );
}
