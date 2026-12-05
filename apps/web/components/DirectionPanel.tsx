"use client";

import { useEffect, useRef, useState } from "react";
import * as dir from "@supportlab/core/content/direction";
import { postJson } from "@/lib/imageClient";

interface Props {
  planItemId: string;
  scenes: { role: string; onScreenText: string; durationSec: number }[];
  initial?: dir.EditDirection;
  aiLabel: string;
}

const ROLE: Record<string, string> = { hook: "훅", context: "상황", demo: "보여주기", result: "결과", cta: "마무리" };

/** 편집 연출: AI가 트렌드·장면 역할에 맞춰 정하고, 사람이 고친다. 고치면 바로 저장되고 '편집하기'에 그대로 쓰인다 */
export function DirectionPanel(p: Props) {
  const [d, setD] = useState<dir.EditDirection | undefined>(p.initial?.scenes.length === p.scenes.length ? p.initial : undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const save = (next: dir.EditDirection) => {
    setD(next);
    setSaved(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await postJson("/api/studio/direction", { planItemId: p.planItemId, direction: next }, "PUT");
        setSaved(true);
      } catch (e) {
        setMsg({ ok: false, text: (e as Error).message });
      }
    }, 500);
  };

  async function ask() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await postJson<{ direction: dir.EditDirection; note?: string; source: string }>("/api/studio/direction", { planItemId: p.planItemId });
      setD(r.direction);
      setSaved(true);
      setMsg({ ok: r.source === "ai", text: r.note ?? "연출을 정했어요. 마음에 안 드는 곳만 바꾸세요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  const scene = (i: number, patch: Partial<dir.SceneDirection>) => d && save({ ...d, source: "user", scenes: d.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  return (
    <div className="dirpanel">
      <div className="row between">
        <b>편집 연출 · 자막 · 전환 · 확대</b>
        <span className="row" style={{ gap: 6 }}>
          {d && <span className="small muted">{saved ? "저장됨" : "저장 중…"}</span>}
          <button type="button" className="btn sm" onClick={ask} disabled={busy}>{busy ? "정하는 중…" : d ? "AI로 다시 정하기" : "AI 연출 받기"}</button>
        </span>
      </div>
      {!d && <span className="small muted">고른 트렌드 형식과 장면 역할에 맞춰 자막 모양, 장면 전환, 확대를 정해요. 받지 않으면 형식에 맞춘 기본 연출로 편집해요. {p.aiLabel}</span>}
      {msg && <div className={`note small ${msg.ok ? "" : "warn"}`} role="status">{msg.text}</div>}
      {d && (
        <>
          {d.why && <p className="small" style={{ margin: 0 }}>🎬 {d.why}</p>}
          <div className="dir-global">
            <label className="small">자막 모양
              <select value={d.captionStyle} onChange={(e) => save({ ...d, source: "user", captionStyle: e.target.value as dir.CaptionStyle })}>
                {Object.entries(dir.CAPTION_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <label className="small">자막 위치
              <select value={d.captionPos} onChange={(e) => save({ ...d, source: "user", captionPos: e.target.value as dir.CaptionPos })}>
                {Object.entries(dir.CAPTION_POS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="small">빈 곳 채우기
              <select value={d.background} onChange={(e) => save({ ...d, source: "user", background: e.target.value as dir.Background })}>
                {Object.entries(dir.BACKGROUNDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="small">강조색<input type="color" value={d.accent} onChange={(e) => save({ ...d, source: "user", accent: e.target.value })} /></label>
          </div>
          <ol className="dir-scenes">
            {d.scenes.map((s, i) => (
              <li key={i}>
                <span className="small"><b>{i + 1}. {ROLE[p.scenes[i]?.role ?? ""] ?? ""}</b> {p.scenes[i]?.onScreenText || <span className="muted">자막 없음</span>}</span>
                <div className="row" style={{ gap: 6 }}>
                  {i > 0 ? (
                    <select aria-label={`${i + 1}번 장면 전환`} value={s.transition} onChange={(e) => scene(i, { transition: e.target.value as dir.Transition })}>
                      {Object.entries(dir.TRANSITIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  ) : <span className="small muted">시작</span>}
                  <select aria-label={`${i + 1}번 장면 확대`} value={s.zoom} onChange={(e) => scene(i, { zoom: e.target.value as dir.Zoom })}>
                    {Object.entries(dir.ZOOMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {p.scenes[i]?.onScreenText && (
                    <input aria-label={`${i + 1}번 장면 강조 단어`} value={s.emphasis} placeholder="강조 단어" onChange={(e) => scene(i, { emphasis: e.target.value })} style={{ width: 110 }} />
                  )}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
