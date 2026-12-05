"use client";
import { ReviewList, type ReviewIssue } from "./ReviewList";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as content from "@supportlab/core/content/shared";
import { drawCard, loadCardFonts, pointNoOf } from "./cardDraw";
import { loadImage, photoToFeedJpeg, uploadJpeg, canvasToJpeg, postJson } from "@/lib/imageClient";
import { FeedSchedule } from "./FeedSchedule";

type Img = { key: string; url: string };

interface Props {
  planItemId: string;
  title: string;
  product: string;
  handle?: string;
  aiLabel: string;
  initial: { deck?: content.CardDeck; notes: string; photos: Img[]; images: Img[]; caption: string };
  schedule: { defaultAt: string; demo: boolean };
}

/** 한 장 미리보기 (캔버스를 화면에 맞게 줄여 보여 준다) */
function SlideCanvas({ slide, index, total, theme, photo, handle, pointNo, stepLabel }: { slide: content.CardSlide; index: number; total: number; theme: content.CardTheme; photo?: HTMLImageElement; handle?: string; pointNo?: number; stepLabel?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [fonts, setFonts] = useState(false);
  useEffect(() => {
    loadCardFonts().then(() => setFonts(true));
  }, []);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    drawCard(ctx, slide, { theme, index, total, photo, handle, pointNo, stepLabel });
  }, [slide, index, total, theme, photo, handle, fonts, pointNo, stepLabel]);
  return <canvas ref={ref} width={1080} height={1350} className="card-canvas" aria-label={`${index + 1}번째 장 미리보기`} />;
}

export function CardStudio(p: Props) {
  const router = useRouter();
  const [type, setType] = useState<content.CardType>(p.initial.deck?.type ?? "info");
  const [count, setCount] = useState(p.initial.deck?.slides.length ?? 7);
  const [notes, setNotes] = useState(p.initial.notes);
  const [themeId, setThemeId] = useState(p.initial.deck?.themeId ?? "paper");
  const [photos, setPhotos] = useState<Img[]>(p.initial.photos);
  const [bitmaps, setBitmaps] = useState<Record<string, HTMLImageElement>>({});
  const [deck, setDeck] = useState<content.CardDeck | undefined>(p.initial.deck);
  const [images, setImages] = useState<Img[]>(p.initial.images);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [review, setReview] = useState<ReviewIssue[]>([]);
  const [dirty, setDirty] = useState(false);
  const [caption, setCaption] = useState(p.initial.caption);
  const theme = content.themeOf(themeId);

  // 배경 사진을 그림으로 불러 둔다
  useEffect(() => {
    for (const ph of photos) {
      if (bitmaps[ph.key]) continue;
      loadImage(ph.url).then((img) => setBitmaps((b) => ({ ...b, [ph.key]: img }))).catch(() => undefined);
    }
  }, [photos, bitmaps]);

  const checks = deck ? content.cardChecks(deck) : [];
  const photoOf = (s: content.CardSlide) => (s.photo !== undefined && photos[s.photo] ? bitmaps[photos[s.photo]!.key] : undefined);

  async function addPhotos(list: FileList | null) {
    if (!list?.length) return;
    setBusy("사진 올리는 중…");
    setMsg(null);
    try {
      const room = content.CAROUSEL_MAX - photos.length;
      const out: Img[] = [];
      for (const [i, f] of [...list].slice(0, room).entries()) out.push(await uploadJpeg(p.planItemId, "cardbg", photos.length + i, await photoToFeedJpeg(f)));
      setPhotos((x) => [...x, ...out]);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  async function generate() {
    setBusy("문구 쓰는 중…");
    setMsg(null);
    try {
      const r = await postJson<{ review?: ReviewIssue[]; deck: content.CardDeck; note?: string; source: string }>("/api/studio/card", { planItemId: p.planItemId, type, count, notes, themeId, photoKeys: photos.map((x) => x.key), product: p.product });
      setDeck(r.deck);
      setImages([]);
      if (r.deck.caption) setCaption(r.deck.caption);
      setDirty(false);
      setReview(r.review ?? []);
      setMsg({ ok: r.source === "ai", text: r.note ?? "문구를 만들었어요. 장마다 고쳐 보세요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  function edit(i: number, patch: Partial<content.CardSlide>) {
    if (!deck) return;
    setDeck({ ...deck, slides: deck.slides.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
    setDirty(true);
  }
  function move(i: number, d: -1 | 1) {
    if (!deck) return;
    const j = i + d;
    if (j < 0 || j >= deck.slides.length) return;
    const s = [...deck.slides];
    [s[i], s[j]] = [s[j]!, s[i]!];
    setDeck({ ...deck, slides: s });
    setDirty(true);
  }
  function remove(i: number) {
    if (!deck || deck.slides.length <= content.CARD_MIN) return;
    setDeck({ ...deck, slides: deck.slides.filter((_, k) => k !== i) });
    setDirty(true);
  }
  function addSlide() {
    if (!deck || deck.slides.length >= content.CAROUSEL_MAX) return;
    const s = [...deck.slides];
    s.splice(Math.max(1, s.length - 2), 0, { role: "point", title: "", body: "" });
    setDeck({ ...deck, slides: s });
    setDirty(true);
  }

  /** 장마다 1080×1350 JPEG로 그려 올리고 저장 */
  async function makeImages() {
    if (!deck) return;
    setBusy("이미지 만드는 중…");
    setMsg(null);
    try {
      await loadCardFonts();
      const c = document.createElement("canvas");
      c.width = 1080;
      c.height = 1350;
      const ctx = c.getContext("2d")!;
      const out: Img[] = [];
      for (const [i, s] of deck.slides.entries()) {
        setBusy(`이미지 만드는 중… ${i + 1}/${deck.slides.length}`);
        drawCard(ctx, s, { theme, index: i, total: deck.slides.length, photo: photoOf(s), handle: p.handle, pointNo: pointNoOf(deck.slides, i), stepLabel: deck.type === "steps" });
        out.push(await uploadJpeg(p.planItemId, "card", i, await canvasToJpeg(c, 0.92)));
      }
      await postJson("/api/studio/card", { planItemId: p.planItemId, deck: { ...deck, themeId, caption }, photoKeys: photos.map((x) => x.key), imageKeys: out.map((x) => x.key) }, "PUT");
      setImages(out);
      setDirty(false);
      setMsg({ ok: true, text: `${out.length}장을 만들었어요. 아래에서 캡션을 확인하고 예약하세요.` });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="card">
        <h2>① 어떤 카드뉴스로 만들까요?</h2>
        <div className="fmt-grid">
          {content.CARD_TYPES.map((t) => (
            <button key={t.id} type="button" className={`fmt-card ${type === t.id ? "on" : ""}`} onClick={() => setType(t.id)} aria-pressed={type === t.id}>
              <b>{t.name}</b>
              <span className="small muted">{t.desc}</span>
              <span className="small">예: {t.example}</span>
            </button>
          ))}
        </div>
        <label>
          장 수 · <b>{count}장</b> <span className="small muted">(8~10장이 저장률이 높다는 분석이 많아요 · 자동 게시는 10장까지)</span>
          <input type="range" min={content.CARD_MIN} max={content.CAROUSEL_MAX} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
        <label>
          담을 내용 <span className="small muted">— 정보·경험·숫자를 메모처럼. 여기 없는 숫자나 사실은 AI가 지어내지 않아요.</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} style={{ minHeight: 110 }} placeholder={`예: ${p.product} 노이즈 캔슬링 켜면 지하철 소음이 거의 안 들림\n시험 기간에 도서관 갈 때 매일 씀\n아쉬운 점: 케이스가 미끄러움`} />
        </label>
        <div className="grid" style={{ gap: 6 }}>
          <span className="small"><b>배경으로 쓸 내 사진</b> (선택 · 직접 찍은 사진이 있으면 AI 티가 줄어요)</span>
          <div className="thumbs">
            {photos.map((ph, i) => (
              <div key={ph.key} className="thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.url} alt={`사진 ${i + 1}`} />
                <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => setPhotos((x) => x.filter((y) => y.key !== ph.key))}>✕</button>
              </div>
            ))}
            {photos.length < content.CAROUSEL_MAX && (
              <label className="thumb add">
                ＋<input type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
              </label>
            )}
          </div>
        </div>
        <div className="row" role="radiogroup" aria-label="색 테마">
          <span className="small"><b>색</b></span>
          {content.CARD_THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={themeId === t.id} className={`theme-chip ${themeId === t.id ? "on" : ""}`} onClick={() => { setThemeId(t.id); setDirty(true); }} style={{ background: t.bg, color: isDarkHex(t.bg) ? "#fff" : t.ink, borderColor: t.accent }}>
              {t.name}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn pri" onClick={generate} disabled={!!busy}>{deck ? "문구 다시 만들기" : "문구 만들기"}</button>
          <span className="small muted">{p.aiLabel}</span>
        </div>
      </section>

      {busy && <div className="pending" role="status"><i className="spin" aria-hidden="true" />{busy}</div>}
      {msg && <div className={`note small ${msg.ok ? "" : "warn"}`} role="status">{msg.text}</div>}
      <ReviewList issues={review} />

      {deck && (
        <section className="card">
          <div className="row between">
            <h2>② 장마다 고치기 · {deck.slides.length}장</h2>
            <button type="button" className="btn" onClick={addSlide} disabled={deck.slides.length >= content.CAROUSEL_MAX}>＋ 장 추가</button>
          </div>
          {checks.length > 0 && (
            <ul className="small" style={{ margin: 0, color: "var(--warn)" }}>
              {checks.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
          <div className="card-strip">
            {deck.slides.map((s, i) => (
              <article key={i} className="card-edit">
                <SlideCanvas slide={s} index={i} total={deck.slides.length} theme={theme} photo={photoOf(s)} handle={p.handle} pointNo={pointNoOf(deck.slides, i)} stepLabel={deck.type === "steps"} />
                <label className="small">제목 <span className="muted">({[...s.title].length}자{i === 0 ? ` · ${content.COVER_MAX}자 안` : ""})</span>
                  <input value={s.title} onChange={(e) => edit(i, { title: e.target.value })} maxLength={80} />
                </label>
                <label className="small">본문
                  <textarea value={s.body} onChange={(e) => edit(i, { body: e.target.value })} maxLength={300} style={{ minHeight: 70 }} />
                </label>
                {photos.length > 0 && (
                  <label className="small">배경 사진
                    <select value={s.photo ?? -1} onChange={(e) => edit(i, { photo: Number(e.target.value) >= 0 ? Number(e.target.value) : undefined })}>
                      <option value={-1}>색 배경</option>
                      {photos.map((_, k) => <option key={k} value={k}>사진 {k + 1}</option>)}
                    </select>
                  </label>
                )}
                <div className="row" style={{ gap: 4 }}>
                  <button type="button" className="btn sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${i + 1}번째 장 앞으로`}>←</button>
                  <button type="button" className="btn sm" onClick={() => move(i, 1)} disabled={i === deck.slides.length - 1} aria-label={`${i + 1}번째 장 뒤로`}>→</button>
                  <button type="button" className="btn sm warn" onClick={() => remove(i)} disabled={deck.slides.length <= content.CARD_MIN}>삭제</button>
                </div>
              </article>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn pri" onClick={makeImages} disabled={!!busy}>{images.length && !dirty ? "이미지 다시 만들기" : "③ 이미지 만들기"}</button>
            {dirty && images.length > 0 && <span className="small" style={{ color: "var(--warn)" }}>고친 내용이 있어요. 이미지를 다시 만들어 주세요.</span>}
          </div>
        </section>
      )}

      {images.length > 0 && (
        <section className="card">
          <h2>만든 이미지 · {images.length}장</h2>
          <div className="thumbs">
            {images.map((im, i) => (
              <a key={im.key} href={im.url} download={`card_${i + 1}.jpg`} className="thumb big" title="눌러서 저장">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={im.url} alt={`${i + 1}번째 장`} />
              </a>
            ))}
          </div>
          <span className="small muted">사진을 누르면 한 장씩 저장돼요. 인스타에 직접 올려도 되고, 아래에서 예약해도 돼요.</span>
        </section>
      )}
      {images.length > 0 && !dirty && <FeedSchedule planItemId={p.planItemId} caption={caption} onCaption={setCaption} defaultAt={p.schedule.defaultAt} demo={p.schedule.demo} count={images.length} />}
    </div>
  );
}

function isDarkHex(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
}
