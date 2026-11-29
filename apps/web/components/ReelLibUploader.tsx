"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signReelUploadAction } from "@/lib/actions";

/** 팀: 요즘 릴스 화면 녹화 올리기 → 컷 분석 → AI 형식 라벨 → 자동 검수 */
export function ReelLibUploader() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [keywords, setKeywords] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    if (!file) return;
    setBusy(true);
    try {
      setMsg("화면 녹화 올리는 중…");
      const signed = await signReelUploadAction(file.name);
      let res: Response;
      if (signed) {
        const up = new FormData();
        up.append("cacheControl", "60");
        up.append("", file);
        const put = await fetch(signed.signedUrl, { method: "PUT", body: up, headers: { "x-upsert": "true" } });
        if (!put.ok) throw new Error(`업로드 실패 (${put.status})`);
        setMsg("컷을 재고 AI가 형식을 읽는 중… (30초~1분)");
        res = await fetch("/api/reels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storageKey: signed.storageKey, link, keywords }) });
      } else {
        const fd = new FormData();
        fd.set("video", file);
        fd.set("link", link);
        fd.set("keywords", keywords);
        setMsg("컷을 재고 AI가 형식을 읽는 중… (30초~1분)");
        res = await fetch("/api/reels", { method: "POST", body: fd });
      }
      const j = (await res.json().catch(() => ({}))) as { error?: string; status?: string; via?: string; name?: string };
      if (!res.ok) throw new Error(j.error ?? "분석하지 못했어요");
      setMsg(
        j.status === "approved"
          ? `“${j.name}” 형식이 라이브러리에 들어갔어요 (${j.via === "auto" ? "AI 두 번 일치" : "AI 판정"}).`
          : "AI 라벨이 엇갈리거나 실패해서 '확인 필요'에 넣었어요. 아래에서 확인해 주세요.",
      );
      setFile(null);
      setLink("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "분석하지 못했어요");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid" style={{ gap: 10 }}>
      <label>
        화면 녹화 <span className="small muted">(릴스 하나를 처음부터 끝까지)</span>
        <input type="file" accept="video/*" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label style={{ flex: 2, minWidth: 220 }}>
          원본 링크 <span className="small muted">(선택)</span>
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.instagram.com/reel/..." disabled={busy} />
        </label>
        <label style={{ flex: 1, minWidth: 160 }}>
          찾은 검색어 <span className="small muted">(선택)</span>
          <input type="text" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="새내기 AI" disabled={busy} />
        </label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn pri" onClick={() => void send()} disabled={busy || !file}>
          {busy ? "분석 중…" : "올리고 형식 뽑기"}
        </button>
        {msg && <span className="small" role="status">{msg}</span>}
      </div>
      <span className="small muted">영상은 분석이 끝나면 바로 지워요. 남는 건 원본 링크 · 컷 길이 · 형식 설명뿐이에요.</span>
    </div>
  );
}
