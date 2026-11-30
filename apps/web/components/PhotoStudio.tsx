"use client";

import { useState } from "react";
import { content } from "@supportlab/core";
import { photoToFeedJpeg, uploadJpeg, postJson } from "@/lib/imageClient";
import { FeedSchedule } from "./FeedSchedule";

type Img = { key: string; url: string };

interface Props {
  planItemId: string;
  aiLabel: string;
  initial: { photos: Img[]; style: content.PhotoStyle; caption: string; experience: string };
  schedule: { defaultAt: string; demo: boolean };
}

/** 사진 게시물: 내 사진 올리기 → AI가 첫 장·순서·캡션 제안 → 고치고 예약 */
export function PhotoStudio(p: Props) {
  const [photos, setPhotos] = useState<Img[]>(p.initial.photos);
  const [style, setStyle] = useState<content.PhotoStyle>(p.initial.style);
  const [experience, setExperience] = useState(p.initial.experience);
  const [caption, setCaption] = useState(p.initial.caption);
  const [notes, setNotes] = useState<string[]>([]);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const st = content.PHOTO_STYLES.find((x) => x.id === style)!;

  const save = (list: Img[], cap = caption) => postJson("/api/studio/photo", { planItemId: p.planItemId, photoKeys: list.map((x) => x.key), style, caption: cap }, "PUT").catch(() => undefined);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    setBusy("사진 올리는 중…");
    setMsg(null);
    try {
      const room = content.CAROUSEL_MAX - photos.length;
      const out: Img[] = [];
      for (const [i, f] of [...list].slice(0, room).entries()) {
        setBusy(`사진 올리는 중… ${i + 1}/${Math.min(room, list.length)}`);
        out.push(await uploadJpeg(p.planItemId, "photo", photos.length + i, await photoToFeedJpeg(f)));
      }
      const next = [...photos, ...out];
      setPhotos(next);
      await save(next);
      if (list.length > room) setMsg({ ok: false, text: `자동 게시는 ${content.CAROUSEL_MAX}장까지라서 ${list.length - room}장은 빼고 올렸어요.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= photos.length) return;
    const next = [...photos];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setPhotos(next);
    setNotes([]);
    void save(next);
  }
  function remove(i: number) {
    const next = photos.filter((_, k) => k !== i);
    setPhotos(next);
    setNotes([]);
    void save(next);
  }

  async function suggest() {
    setBusy("사진을 보고 순서와 캡션을 고르는 중…");
    setMsg(null);
    try {
      const r = await postJson<{ order: string[]; notes: string[]; caption: string; question: string; note?: string; source: string }>("/api/studio/photo", { planItemId: p.planItemId, style, experience, photoKeys: photos.map((x) => x.key) });
      const byKey = new Map(photos.map((x) => [x.key, x]));
      setPhotos(r.order.map((k) => byKey.get(k)!).filter(Boolean));
      setNotes(r.notes);
      setCaption(r.caption);
      setAsk(r.question);
      setMsg({ ok: r.source === "ai", text: r.note ?? "첫 장과 순서, 캡션을 골랐어요. 마음에 안 들면 화살표로 바꾸세요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="card">
        <h2>① 어떤 게시물인가요?</h2>
        <div className="fmt-grid">
          {content.PHOTO_STYLES.map((x) => (
            <button key={x.id} type="button" className={`fmt-card ${style === x.id ? "on" : ""}`} onClick={() => setStyle(x.id)} aria-pressed={style === x.id}>
              <b>{x.name}</b>
              <span className="small muted">{x.desc}</span>
            </button>
          ))}
        </div>
        <p className="small muted" style={{ margin: 0 }}>💡 {st.tip}</p>
      </section>

      <section className="card">
        <div className="row between">
          <h2>② 사진 올리기 · {photos.length}/{content.CAROUSEL_MAX}장</h2>
          <span className="small muted">세로 사진은 인스타 자동 게시 규격(4:5)에 맞춰 위아래를 조금 잘라요.</span>
        </div>
        <div className="thumbs">
          {photos.map((ph, i) => (
            <div key={ph.key} className="thumb big">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.url} alt={`${i + 1}번째 사진`} />
              {i === 0 && <span className="thumb-tag">첫 장</span>}
              <button type="button" aria-label={`${i + 1}번째 사진 빼기`} onClick={() => remove(i)}>✕</button>
              <div className="thumb-move">
                <button type="button" aria-label={`${i + 1}번째 사진 앞으로`} onClick={() => move(i, -1)} disabled={i === 0}>←</button>
                <button type="button" aria-label={`${i + 1}번째 사진 뒤로`} onClick={() => move(i, 1)} disabled={i === photos.length - 1}>→</button>
              </div>
              {notes[i] && <span className="thumb-note">{notes[i]}</span>}
            </div>
          ))}
          {photos.length < content.CAROUSEL_MAX && (
            <label className="thumb big add">
              ＋ 사진<input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} />
            </label>
          )}
        </div>
        <label>
          이 사진들에 얽힌 내 경험 <span className="small muted">— 캡션은 이 내용으로만 써요</span>
          <textarea value={experience} onChange={(e) => setExperience(e.target.value)} maxLength={1000} style={{ minHeight: 80 }} placeholder="예: 시험 끝나고 친구들이랑 처음 가 본 전시. 갤탭으로 메모하면서 봤더니 나중에 정리하기 편했어요." />
        </label>
        <div className="row">
          <button type="button" className="btn pri" onClick={suggest} disabled={!!busy || !photos.length}>순서·캡션 추천받기</button>
          <span className="small muted">{p.aiLabel}</span>
        </div>
        {ask && <div className="note warn small" role="status"><b>코치</b> · {ask}</div>}
      </section>

      {busy && <div className="pending" role="status"><i className="spin" aria-hidden="true" />{busy}</div>}
      {msg && <div className={`note small ${msg.ok ? "" : "warn"}`} role="status">{msg.text}</div>}

      {photos.length > 0 && (
        <FeedSchedule
          planItemId={p.planItemId}
          caption={caption}
          onCaption={(v) => {
            setCaption(v);
          }}
          defaultAt={p.schedule.defaultAt}
          demo={p.schedule.demo}
          count={photos.length}
        />
      )}
    </div>
  );
}
