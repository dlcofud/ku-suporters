"use client";

import { useState } from "react";

export interface FormatCard {
  id: string;
  name: string;
  desc: string;
  hook: string;
  fit: string;
  example: string;
  cuts: number[];
}

interface XTrend {
  ok: boolean;
  cached?: boolean;
  message?: string;
  keywords?: string[];
  top?: { id: string; excerpt: string; url: string; likes: number; reposts: number; why?: string[] }[];
  dropped?: number;
  phrases?: string[];
  style?: string[];
  count?: number;
}

/** 촬영 가이드에 함께 보낼 트렌드 선택 */
export interface TrendChoice {
  format?: string;
  keywords: string[];
  style: string[];
  phrases: string[];
  examples: string[];
}

/**
 * ⓪ 요즘 트렌드에서 고르기: 릴스 형식 카드 하나 + (선택) X에서 읽은 요즘 말투.
 * 고른 것은 부모(ShootForm)가 촬영 가이드 요청에 함께 보낸다.
 */
export function TrendPicker({ formats, defaultKeywords, xOn, value, onChange, disabled }: {
  formats: FormatCard[];
  defaultKeywords: string[];
  xOn: boolean;
  value: TrendChoice;
  onChange: (v: TrendChoice) => void;
  disabled?: boolean;
}) {
  const [q, setQ] = useState(defaultKeywords.join(", "));
  const [x, setX] = useState<XTrend | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/studio/trends?q=${encodeURIComponent(q.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).join(","))}`);
      const j = (await res.json()) as XTrend;
      setX(j);
      if (j.ok) onChange({ ...value, keywords: j.keywords ?? [], style: j.style ?? [], phrases: j.phrases ?? [], examples: [] });
    } catch {
      setX({ ok: false, message: "불러오지 못했어요. 조금 뒤에 다시 해 주세요." });
    } finally {
      setLoading(false);
    }
  }

  const toggleEx = (t: string) => {
    const has = value.examples.includes(t);
    onChange({ ...value, examples: has ? value.examples.filter((e) => e !== t) : [...value.examples, t].slice(0, 3) });
  };

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="grid" style={{ gap: 6 }}>
        <b className="small">릴스 형식 고르기 <span className="muted">· 요즘 조회수 잘 나오는 구성</span></b>
        <div className="fmt-grid" role="radiogroup" aria-label="릴스 형식">
          {formats.map((f) => {
            const on = value.format === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`fmt-card${on ? " on" : ""}`}
                disabled={disabled}
                onClick={() => onChange({ ...value, format: on ? undefined : f.id })}
              >
                <span className="fmt-name">{f.name}</span>
                <span className="small">{f.desc}</span>
                <span className="fmt-cuts" aria-hidden="true">{f.cuts.map((c, i) => <i key={i} style={{ flex: c }} />)}</span>
                <span className="small muted">{Math.round(f.cuts.reduce((s, c) => s + c, 0))}초 · 컷 {f.cuts.length}개 · {f.fit}</span>
                <span className="fmt-ex small">“{f.example}”</span>
              </button>
            );
          })}
        </div>
        {value.format && <span className="small muted">첫 장면: {formats.find((f) => f.id === value.format)?.hook}</span>}
      </div>

      <div className="grid" style={{ gap: 6 }}>
        <b className="small">요즘 말투 참고 <span className="muted">· X(트위터)에서 최근 7일 반응 좋은 글</span></b>
        {!xOn ? (
          <span className="small muted">X 연결 전이라 형식 카드만 쓸 수 있어요.</span>
        ) : (
          <>
            <div className="row" style={{ gap: 6 }}>
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 새내기 AI, 신입생 시간표" style={{ flex: 1, minWidth: 200 }} disabled={disabled || loading} />
              <button type="button" className="btn" onClick={() => void load()} disabled={disabled || loading || !q.trim()}>{loading ? "불러오는 중…" : "요즘 글 보기"}</button>
            </div>
            <span className="small muted">띄어쓰기 = <b>모두 포함</b> · 쉼표 = <b>그중 하나</b>. &ldquo;새내기AI&rdquo;처럼 붙여 쓰면 &ldquo;새내기 AI&rdquo;로 나눠 찾아요.</span>
            {x && !x.ok && <p className="note warn small" style={{ margin: 0 }}>{x.message}</p>}
            {x?.ok && (
              <div className="grid" style={{ gap: 8 }}>
                <span className="small muted">글 {x.count}개를 읽고{x.dropped ? ` 거친 글 ${x.dropped}개를 뺀 뒤` : ""} <b>내 계정 관심사와 가까운 순</b>으로 보여 줘요{x.cached ? " (오늘 불러온 결과)" : ""}. 말투만 참고하고 문장은 그대로 쓰지 않아요.</span>
                {!!x.style?.length && <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{x.style.map((s) => <span key={s} className="tag">{s}</span>)}</div>}
                {!!x.phrases?.length && (
                  <span className="small">자주 나온 표현: {x.phrases.map((p) => <span key={p} className="tag k-hl" style={{ marginRight: 4 }}>{p}</span>)}</span>
                )}
                <ul className="clean x-list">
                  {x.top?.map((p) => {
                    const on = value.examples.includes(p.excerpt);
                    return (
                      <li key={p.id} className={on ? "on" : ""}>
                        <label className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                          <input type="checkbox" checked={on} onChange={() => toggleEx(p.excerpt)} disabled={disabled || (!on && value.examples.length >= 3)} />
                          <span className="small">{p.excerpt}</span>
                        </label>
                        {!!p.why?.length && <span className="small muted">내 관심: {p.why.join(" · ")}</span>}
                        <a className="small muted" href={p.url} target="_blank" rel="noreferrer">♥ {p.likes} · 원문 ↗</a>
                      </li>
                    );
                  })}
                </ul>
                <span className="small muted">말투를 따라 하고 싶은 글을 최대 3개 고르세요. 고른 글의 단어는 기억해 두고 <b>다음 검색 때 비슷한 글을 위로</b> 올려요.</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
