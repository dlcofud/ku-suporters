"use client";
import { ReviewList, type ReviewIssue } from "./ReviewList";

import { useState } from "react";
import * as content from "@supportlab/core/content/shared";
import { photoToBlogJpeg, uploadJpeg, postJson } from "@/lib/imageClient";
import { CopyButton } from "./CopyButton";

type Img = { key: string; url: string };

interface Props {
  planItemId: string;
  aiLabel: string;
  initial: { draft?: content.BlogDraft; mission: content.BlogMission; photos: Img[]; experience: string };
}

const MAX_PHOTOS = 20;

/** 네이버 블로그 원고: 미션 기준 + 경험 + 사진 → 원고 → 고치기 → 복사해서 붙여 넣기 */
export function BlogStudio(p: Props) {
  const [mission, setMission] = useState<content.BlogMission>(p.initial.mission);
  const [guide, setGuide] = useState("");
  const [experience, setExperience] = useState(p.initial.experience);
  const [photos, setPhotos] = useState<Img[]>(p.initial.photos);
  const [draft, setDraft] = useState<content.BlogDraft | undefined>(p.initial.draft);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [review, setReview] = useState<ReviewIssue[]>([]);
  const [saved, setSaved] = useState(true);

  const m = (patch: Partial<content.BlogMission>) => {
    setMission((x) => ({ ...x, ...patch }));
    setSaved(false);
  };
  const live = draft ? { ...draft, adLine: mission.adLine } : undefined;
  const checks = live ? content.blogChecks(live, mission, photos.length) : [];
  const text = live ? content.blogToText(live) : "";

  async function add(list: FileList | null) {
    if (!list?.length) return;
    setBusy("사진 올리는 중…");
    try {
      const room = MAX_PHOTOS - photos.length;
      const out: Img[] = [];
      for (const [i, f] of [...list].slice(0, room).entries()) {
        setBusy(`사진 올리는 중… ${i + 1}/${Math.min(room, list.length)}`);
        out.push(await uploadJpeg(p.planItemId, "blog", photos.length + i, await photoToBlogJpeg(f)));
      }
      setPhotos((x) => [...x, ...out]);
      setSaved(false);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  async function write() {
    setBusy("원고 쓰는 중… (30초~1분)");
    setMsg(null);
    try {
      const r = await postJson<{ review?: ReviewIssue[]; draft: content.BlogDraft; mission: content.BlogMission; question: string; note?: string; source: string }>("/api/studio/blog", { planItemId: p.planItemId, mission, experience, guide, photoKeys: photos.map((x) => x.key) });
      setDraft(r.draft);
      setMission(r.mission);
      setAsk(r.question);
      setSaved(true);
      setReview(r.review ?? []);
      setMsg({ ok: r.source === "ai", text: r.note ?? "원고를 썼어요. 아래 점검 결과를 보고 고쳐 주세요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  async function save() {
    if (!live) return;
    setBusy("저장하는 중…");
    try {
      await postJson("/api/studio/blog", { planItemId: p.planItemId, draft: live, mission, photoKeys: photos.map((x) => x.key) }, "PUT");
      setSaved(true);
      setMsg({ ok: true, text: "저장했어요." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }

  const edit = (patch: Partial<content.BlogDraft>) => {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setSaved(false);
  };
  const editSec = (i: number, patch: Partial<content.BlogSection>) => draft && edit({ sections: draft.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="card">
        <h2>① 미션 기준</h2>
        <p className="small muted" style={{ margin: 0 }}>네이버는 자동 게시를 막아 두어서, 완성 원고를 만들어 복사해 붙여 넣는 방식이에요. 서포터즈 가이드에 있는 기준을 넣어 주세요.</p>
        <div className="grid g2" style={{ gap: 8 }}>
          <label>검색 키워드<input value={mission.keyword} onChange={(e) => m({ keyword: e.target.value })} maxLength={40} placeholder="예: 갤럭시탭 S11 후기" /></label>
          <label>본문 키워드 횟수<input type="number" min={1} max={10} value={mission.keywordTimes} onChange={(e) => m({ keywordTimes: Number(e.target.value) })} /></label>
          <label>최소 글자 수 (공백 제외)<input type="number" min={300} max={5000} step={100} value={mission.minChars} onChange={(e) => m({ minChars: Number(e.target.value) })} /></label>
          <label>최소 사진 수<input type="number" min={0} max={30} value={mission.minPhotos} onChange={(e) => m({ minPhotos: Number(e.target.value) })} /></label>
        </div>
        <label>광고 표기 (본문 첫 줄) <span className="small muted">— 2024년 12월부터 제목이나 본문 첫 부분에 밝혀야 해요</span>
          <input value={mission.adLine} onChange={(e) => m({ adLine: e.target.value })} maxLength={200} />
        </label>
        <label>미션 가이드 붙여 넣기 (선택) <span className="small muted">— 꼭 넣을 내용·금지어 등</span>
          <textarea value={guide} onChange={(e) => setGuide(e.target.value)} maxLength={2000} style={{ minHeight: 70 }} />
        </label>
      </section>

      <section className="card">
        <h2>② 사진 · 경험</h2>
        <div className="thumbs">
          {photos.map((ph, i) => (
            <div key={ph.key} className="thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.url} alt={`사진 ${i + 1}`} />
              <span className="thumb-tag">{i + 1}</span>
              <button type="button" aria-label={`사진 ${i + 1} 빼기`} onClick={() => { setPhotos((x) => x.filter((y) => y.key !== ph.key)); setSaved(false); }}>✕</button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="thumb add">＋<input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} /></label>
          )}
        </div>
        <span className="small muted">직접 찍은 사진일수록 검색 노출에 유리해요. AI가 사진을 보고 알맞은 문단에 넣어요.</span>
        <label>
          내 경험 <span className="small muted">— 원고는 이 내용으로만 써요. 언제·어디서·좋았던 점·아쉬웠던 점</span>
          <textarea value={experience} onChange={(e) => setExperience(e.target.value)} maxLength={3000} style={{ minHeight: 130 }} />
        </label>
        <div className="row">
          <button type="button" className="btn pri" onClick={write} disabled={!!busy}>{draft ? "원고 다시 쓰기" : "원고 쓰기"}</button>
          <span className="small muted">{p.aiLabel}</span>
        </div>
        {ask && <div className="note warn small" role="status"><b>코치</b> · {ask}</div>}
      </section>

      {busy && <div className="pending" role="status"><i className="spin" aria-hidden="true" />{busy}</div>}
      {msg && <div className={`note small ${msg.ok ? "" : "warn"}`} role="status">{msg.text}</div>}
      <ReviewList issues={review} />

      {live && draft && (
        <section className="card">
          <div className="row between">
            <h2>③ 원고 고치기</h2>
            <div className="row">
              <button type="button" className="btn" onClick={save} disabled={saved || !!busy}>{saved ? "저장됨" : "저장"}</button>
              <CopyButton text={text} />
            </div>
          </div>
          <ul className="blog-checks">
            {checks.map((c) => (
              <li key={c.label} className={c.ok ? "ok" : "no"}><b>{c.ok ? "✓" : "!"} {c.label}</b> <span className="small">{c.detail}</span></li>
            ))}
          </ul>
          <label>제목 <span className="small muted">({[...draft.title].length}자)</span>
            <div className="row" style={{ flexWrap: "nowrap" }}><input value={draft.title} onChange={(e) => edit({ title: e.target.value })} maxLength={80} style={{ flex: 1 }} /><CopyButton text={draft.title} /></div>
          </label>
          <p className="note small" style={{ margin: 0 }}>{mission.adLine}</p>
          <label>도입<textarea value={draft.intro} onChange={(e) => edit({ intro: e.target.value })} style={{ minHeight: 70 }} /></label>
          {draft.sections.map((s, i) => (
            <div key={i} className="blog-sec">
              <input value={s.heading} onChange={(e) => editSec(i, { heading: e.target.value })} maxLength={40} aria-label={`${i + 1}번째 소제목`} style={{ fontWeight: 800 }} />
              {s.photos.length > 0 && (
                <div className="thumbs">
                  {s.photos.map((n) => photos[n] && (
                    <a key={n} className="thumb" href={photos[n]!.url} download={`${String(n + 1).padStart(2, "0")}.jpg`} title={`사진 ${n + 1} 저장`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photos[n]!.url} alt={`사진 ${n + 1}`} />
                      <span className="thumb-tag">{n + 1}</span>
                    </a>
                  ))}
                </div>
              )}
              <textarea value={s.body} onChange={(e) => editSec(i, { body: e.target.value })} style={{ minHeight: 110 }} aria-label={`${i + 1}번째 문단`} />
            </div>
          ))}
          <label>마무리<textarea value={draft.outro} onChange={(e) => edit({ outro: e.target.value })} style={{ minHeight: 60 }} /></label>
          <label>태그 (쉼표로 구분)<input value={draft.tags.join(", ")} onChange={(e) => edit({ tags: e.target.value.split(/[,\s]+/).map((t) => t.replace(/^#/, "")).filter(Boolean) })} /></label>
          <details>
            <summary className="small"><b>붙여 넣을 글 미리보기</b> · [사진 n] 자리에 그 번호 사진을 넣으세요</summary>
            <pre className="ex-text" style={{ maxHeight: 420, overflow: "auto" }}>{text}</pre>
          </details>
          <span className="small muted">사진은 문단 옆 사진을 누르면 번호 이름(01.jpg…)으로 저장돼요. 네이버 블로그 앱에서 순서대로 넣으면 돼요.</span>
        </section>
      )}
    </div>
  );
}
