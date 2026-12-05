"use client";
import { ReviewList, type ReviewIssue } from "./ReviewList";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as content from "@supportlab/core/content/shared";
import { drawPhotoPost, drawSingleCard, loadCardFonts } from "./cardDraw";
import { loadImage, photoToFeedJpeg, uploadJpeg, canvasToJpeg, postJson } from "@/lib/imageClient";
import { FeedSchedule } from "./FeedSchedule";

type Img = { key: string; url: string };
/** 한 장 게시물은 후보 6장, 캐러셀은 게시할 사진 10장까지 */
const maxPhotos = (m: content.PostMode) => (m === "carousel" ? content.CAROUSEL_MAX : 6);

interface Props {
  planItemId: string;
  aiLabel: string;
  handle?: string;
  initial: {
    mode: content.PostMode;
    photos: Img[];
    pick: number;
    headline: string;
    sub: string;
    body: string;
    position: content.OverlayPos;
    themeId: string;
    image?: Img;
    images?: Img[];
    caption: string;
    experience: string;
  };
  schedule: { defaultAt: string; demo: boolean };
}

/**
 * 게시물(한 장): 인상적인 사진 + 짧은 문구, 또는 카드 한 장. 자세한 설명은 캡션에.
 * 미리보기 그대로 1080×1350 JPEG를 만들어 예약한다.
 */
export function PostStudio(p: Props) {
  const router = useRouter();
  const i0 = p.initial;
  const [mode, setMode] = useState<content.PostMode>(i0.mode);
  const [photos, setPhotos] = useState<Img[]>(i0.photos);
  const [pick, setPick] = useState(i0.pick);
  const [headline, setHeadline] = useState(i0.headline);
  const [sub, setSub] = useState(i0.sub);
  const [body, setBody] = useState(i0.body);
  const [position, setPosition] = useState<content.OverlayPos>(i0.position);
  const [themeId, setThemeId] = useState(i0.themeId);
  const [caption, setCaption] = useState(i0.caption);
  const [experience, setExperience] = useState(i0.experience);
  const [useBg, setUseBg] = useState(i0.mode === "card" && i0.photos.length > 0);
  const [image, setImage] = useState<Img | undefined>(i0.mode === "carousel" ? i0.images?.[0] : i0.image);
  const [carouselCount, setCarouselCount] = useState(i0.images?.length ?? 0);
  const [dirty, setDirty] = useState(!i0.image);
  const [why, setWhy] = useState("");
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [review, setReview] = useState<ReviewIssue[]>([]);
  const [bitmaps, setBitmaps] = useState<Record<string, HTMLImageElement>>({});
  const [fonts, setFonts] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = content.themeOf(themeId);
  const photoLike = mode !== "card";
  const MAX = maxPhotos(mode);
  const chosen = photos[pick] ? bitmaps[photos[pick]!.key] : undefined;
  const checks = content.postChecks({ mode, headline, sub, body, caption });

  useEffect(() => {
    loadCardFonts().then(() => setFonts(true));
  }, []);
  useEffect(() => {
    for (const ph of photos) if (!bitmaps[ph.key]) loadImage(ph.url).then((img) => setBitmaps((b) => ({ ...b, [ph.key]: img }))).catch(() => undefined);
  }, [photos, bitmaps]);

  const draw = (ctx: CanvasRenderingContext2D) => {
    if (mode === "carousel" && !headline.trim() && chosen) {
      ctx.drawImage(chosen, 0, 0, 1080, 1350);
      return;
    }
    if (photoLike) drawPhotoPost(ctx, chosen, { headline, sub, position, accent: theme.accent === "#111111" ? "#fff" : theme.accent, handle: p.handle });
    else drawSingleCard(ctx, { headline, body, theme, photo: useBg ? chosen : undefined, handle: p.handle });
  };
  useEffect(() => {
    const c = canvas.current;
    if (c) draw(c.getContext("2d")!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, chosen, headline, sub, body, position, themeId, useBg, fonts]);

  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setDirty(true);
  };

  async function add(list: FileList | null) {
    if (!list?.length) return;
    setBusy("사진 올리는 중…");
    setMsg(null);
    try {
      const room = MAX - photos.length;
      const out: Img[] = [];
      for (const [i, f] of [...list].slice(0, room).entries()) out.push(await uploadJpeg(p.planItemId, "photo", photos.length + i, await photoToFeedJpeg(f)));
      setPhotos((x) => [...x, ...out]);
      setDirty(true);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  async function suggest() {
    setBusy(photoLike ? "사진을 보고 고르는 중…" : "문구 쓰는 중…");
    setMsg(null);
    try {
      const r = await postJson<{ review?: ReviewIssue[]; plan: content.PostPlan; why: string; question: string; note?: string; source: string }>("/api/studio/photo", { planItemId: p.planItemId, mode, experience, photoKeys: photos.map((x) => x.key) });
      if (mode === "carousel" && r.plan.pick > 0 && photos[r.plan.pick]) {
        // 캐러셀은 고른 표지 사진을 맨 앞으로
        const next = [photos[r.plan.pick]!, ...photos.filter((_, k) => k !== r.plan.pick)];
        setPhotos(next);
        setPick(0);
      } else setPick(r.plan.pick);
      setHeadline(r.plan.headline);
      setSub(r.plan.sub);
      setBody(r.plan.body);
      setPosition(r.plan.position);
      setCaption(r.plan.caption);
      setWhy(r.why);
      setAsk(r.question);
      setDirty(true);
      setReview(r.review ?? []);
      setMsg({ ok: r.source === "ai", text: r.note ?? "문구와 캡션을 만들었어요. 미리보기를 보며 고쳐 보세요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  async function make() {
    setBusy("게시 이미지 만드는 중…");
    setMsg(null);
    try {
      await loadCardFonts();
      const c = document.createElement("canvas");
      c.width = 1080;
      c.height = 1350;
      draw(c.getContext("2d")!);
      const img = await uploadJpeg(p.planItemId, "card", 0, await canvasToJpeg(c, 0.92));
      // 캐러셀: 첫 장(문구를 얹은 표지) + 나머지 사진은 올린 그대로(이미 4:5 JPEG)
      const imageKeys = mode === "carousel" ? [img.key, ...photos.slice(1).map((x) => x.key)] : undefined;
      await postJson("/api/studio/photo", { planItemId: p.planItemId, mode, photoKeys: photos.map((x) => x.key), pick, headline, sub, body, position, themeId, imageKey: img.key, imageKeys, caption }, "PUT");
      setImage(img);
      setCarouselCount(imageKeys?.length ?? 0);
      setDirty(false);
      setMsg({ ok: true, text: mode === "carousel" ? `표지 포함 ${imageKeys!.length}장을 준비했어요. 아래에서 캡션을 확인하고 예약하세요.` : "게시 이미지를 만들었어요. 아래에서 캡션을 확인하고 예약하세요." });
      router.refresh();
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
    setPick(0);
    setDirty(true);
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="card">
        <h2>① 어떤 게시물인가요?</h2>
        <div className="fmt-grid">
          {content.POST_MODES.map((x) => (
            <button key={x.id} type="button" className={`fmt-card ${mode === x.id ? "on" : ""}`} onClick={() => touch(setMode)(x.id)} aria-pressed={mode === x.id}>
              <b>{x.name}</b>
              <span className="small muted">{x.desc}</span>
            </button>
          ))}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          💡 {mode === "carousel"
            ? "첫 장이 피드에서 보이는 표지예요. 표지에만 짧은 문구를 얹고(없어도 돼요), 나머지 장은 사진 그대로 넘겨 보게 해요. 설명은 캡션에."
            : mode === "photo"
            ? "사진 위 문구는 짧게, 위나 아래 가장자리에 두는 게 좋아요. 문구가 사진을 너무 많이 가리면 오히려 반응이 떨어진다는 연구가 있어요. 자세한 이야기는 캡션에 써요."
            : "카드에는 제목과 핵심 한두 줄만. 글자가 많을수록 좋아요·댓글이 줄어든다는 연구가 있어서, 설명은 캡션으로 보내요."}
        </p>
      </section>

      <section className="card">
        <h2>② {mode === "carousel" ? `사진 순서 · ${photos.length}/${MAX}장` : mode === "photo" ? "사진 고르기" : "내용"}</h2>
        {(photoLike || useBg || photos.length > 0) && (
          <>
            <span className="small muted">{mode === "carousel" ? "사진을 2~10장 올리면 AI가 표지로 쓸 사진을 골라 맨 앞에 둬요. 화살표로 순서를 바꿀 수 있어요. 세로 사진은 4:5로 맞춰요." : mode === "photo" ? `후보 사진을 ${MAX}장까지 올리면 AI가 가장 눈길을 끌 한 장을 골라요. 눌러서 직접 골라도 돼요.` : "배경으로 쓸 사진 (선택)"}</span>
            <div className="thumbs">
              {photos.map((ph, i) => (
                mode === "carousel" ? (
                  <div key={ph.key} className="thumb big">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt={`${i + 1}번째 장`} />
                    <span className="thumb-tag">{i === 0 ? "표지" : i + 1}</span>
                    <button type="button" aria-label={`${i + 1}번째 사진 빼기`} onClick={() => { setPhotos((x) => x.filter((y) => y.key !== ph.key)); setPick(0); setDirty(true); }}>✕</button>
                    <div className="thumb-move">
                      <button type="button" aria-label={`${i + 1}번째 사진 앞으로`} onClick={() => move(i, -1)} disabled={i === 0}>←</button>
                      <button type="button" aria-label={`${i + 1}번째 사진 뒤로`} onClick={() => move(i, 1)} disabled={i === photos.length - 1}>→</button>
                    </div>
                  </div>
                ) : (
                <button key={ph.key} type="button" className={`thumb big pick ${i === pick ? "on" : ""}`} onClick={() => touch(setPick)(i)} aria-pressed={i === pick} aria-label={`사진 ${i + 1} 고르기`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={ph.url} alt="" />
                  {i === pick && <span className="thumb-tag">선택</span>}
                </button>
                )
              ))}
              {photos.length < MAX && (
                <label className="thumb big add">＋ 사진<input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} /></label>
              )}
            </div>
            {why && <span className="small">AI가 고른 이유 · {why}</span>}
          </>
        )}
        {mode === "card" && photos.length > 0 && (
          <label className="check"><input type="checkbox" checked={useBg} onChange={(e) => touch(setUseBg)(e.target.checked)} />고른 사진을 배경으로 쓰기</label>
        )}
        {mode === "card" && photos.length === 0 && (
          <label className="small">배경 사진 (선택)<input type="file" accept="image/*" onChange={(e) => { setUseBg(true); add(e.target.files); }} /></label>
        )}
        <label>
          경험·메모 <span className="small muted">— 문구와 캡션은 이 내용으로만 써요</span>
          <textarea value={experience} onChange={(e) => setExperience(e.target.value)} maxLength={1500} style={{ minHeight: 80 }} placeholder="예: 시험 끝나고 친구랑 간 전시. 갤탭으로 작품 메모하면서 봤는데 집에 와서 정리하기 편했어요." />
        </label>
        <div className="row">
          <button type="button" className="btn pri" onClick={suggest} disabled={!!busy || (photoLike && !photos.length)}>문구·캡션 만들기</button>
          <span className="small muted">{p.aiLabel}</span>
        </div>
        {ask && <div className="note warn small" role="status"><b>코치</b> · {ask}</div>}
      </section>

      {busy && <div className="pending" role="status"><i className="spin" aria-hidden="true" />{busy}</div>}
      {msg && <div className={`note small ${msg.ok ? "" : "warn"}`} role="status">{msg.text}</div>}
      <ReviewList issues={review} />

      <section className="card post-edit">
        <h2>③ 미리보기 · 고치기</h2>
        <div className="post-grid">
          <canvas ref={canvas} width={1080} height={1350} className="card-canvas" aria-label="게시물 미리보기" />
          <div className="grid" style={{ gap: 8, alignContent: "start" }}>
            <label className="small">{mode === "carousel" ? "표지 문구 (선택)" : mode === "photo" ? "사진 위 문구" : "제목"} <span className="muted">({[...headline].length}자{photoLike ? ` · ${content.HEADLINE_MAX}자 안` : ""})</span>
              <input value={headline} onChange={(e) => touch(setHeadline)(e.target.value)} maxLength={40} />
            </label>
            {photoLike ? (
              <>
                <label className="small">작은 문구 (선택)<input value={sub} onChange={(e) => touch(setSub)(e.target.value)} maxLength={40} /></label>
                <div className="row small" role="radiogroup" aria-label="문구 위치">
                  <span>문구 위치</span>
                  {(["top", "bottom", "center"] as const).map((pos) => (
                    <button key={pos} type="button" role="radio" aria-checked={position === pos} className={`fmt-pill ${position === pos ? "on" : ""}`} onClick={() => touch(setPosition)(pos)}>{pos === "top" ? "위" : pos === "bottom" ? "아래" : "가운데"}</button>
                  ))}
                </div>
              </>
            ) : (
              <label className="small">핵심 1~3줄 <span className="muted">({[...body].length}/{content.SINGLE_BODY_MAX}자)</span>
                <textarea value={body} onChange={(e) => touch(setBody)(e.target.value)} maxLength={200} style={{ minHeight: 80 }} />
              </label>
            )}
            <div className="row" role="radiogroup" aria-label="색">
              <span className="small">{photoLike ? "강조색" : "색"}</span>
              {content.CARD_THEMES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={themeId === t.id} className={`theme-chip ${themeId === t.id ? "on" : ""}`} onClick={() => touch(setThemeId)(t.id)} style={{ background: t.bg, color: lum(t.bg) < 128 ? "#fff" : t.ink, borderColor: t.accent }}>{t.name}</button>
              ))}
            </div>
            {checks.length > 0 && <ul className="small" style={{ margin: 0, color: "var(--warn)" }}>{checks.map((c) => <li key={c}>{c}</li>)}</ul>}
            <button type="button" className="btn pri" onClick={make} disabled={!!busy || (photoLike && !chosen) || (mode === "carousel" ? photos.length < 2 : !headline.trim())}>{image && !dirty ? "게시 이미지 다시 만들기" : "게시 이미지 만들기"}</button>
            {image && (
              <a className="small" href={image.url} download="post.jpg">만든 이미지 저장하기</a>
            )}
          </div>
        </div>
      </section>

      {image && !dirty ? (
        <FeedSchedule planItemId={p.planItemId} caption={caption} onCaption={setCaption} defaultAt={p.schedule.defaultAt} demo={p.schedule.demo} count={mode === "carousel" ? carouselCount : 1} />
      ) : (
        <section className="card">
          <label>캡션 <span className="small muted">— 첫 줄은 '더 보기' 전에 보이는 핵심, 아래에 자세한 설명 · {[...caption].length}/2200자</span>
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} style={{ minHeight: 150 }} />
          </label>
          <span className="small muted">게시 이미지를 만들면 예약할 수 있어요.</span>
        </section>
      )}
    </div>
  );
}

function lum(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
