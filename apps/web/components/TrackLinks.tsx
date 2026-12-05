import { repo } from "@/lib/repo";
import { createTrackLinkAction, deleteTrackLinkAction } from "@/lib/actions";
import { publicBase } from "@/lib/publicUrl";
import { CopyButton } from "./CopyButton";
import { SubmitButton } from "./Pending";

const PLACE: Record<string, string> = { bio: "프로필 링크", story: "스토리 링크 스티커", other: "기타" };

/** 이 게시물의 추적 링크: 프로필·스토리에 넣는 짧은 링크와 클릭 수 */
export async function TrackLinks({ userId, planItemId, saved }: { userId: string; planItemId: string; saved?: boolean }) {
  const links = (await repo.listTrackLinks(userId)).filter((l) => l.planItemId === planItemId);
  const stats = await repo.trackStats(links.map((l) => l.code)).catch(() => ({}) as Record<string, { total: number; week: number; refs: Record<string, number> }>);
  const base = await publicBase();
  return (
    <details id="links" className="shoot-details" open={links.length > 0 || saved}>
      <summary className="card fold-head"><b>🔗 추적 링크{links.length ? ` · ${links.length}개` : ""}</b><span className="small muted">프로필·스토리에서 몇 명이 눌렀는지</span></summary>
      <section className="card">
        <p className="small muted" style={{ margin: 0 }}>
          인스타는 캡션·댓글 속 링크를 누를 수 없어서, 링크는 <b>프로필 링크</b>나 <b>스토리 링크 스티커</b>에 넣어요. 이 짧은 링크를 넣으면 누가 몇 번 눌렀는지 이 게시물 기준으로 세요.
          (IP·쿠키는 저장하지 않고, 같은 사람이 10분 안에 다시 누른 건 한 번으로 세요)
        </p>
        {links.length > 0 && (
          <ul className="role-list">
            {links.map((l) => {
              const s = stats[l.code] ?? { total: 0, week: 0, refs: {} };
              const short = `${base}/r/${l.code}`;
              return (
                <li key={l.code} style={{ flexWrap: "wrap" }}>
                  <span className="grid" style={{ gap: 2, minWidth: 0 }}>
                    <b className="small">{l.label || PLACE[l.placement]} · 클릭 {s.total}번 <span className="muted">(최근 7일 {s.week})</span></b>
                    <code className="small" style={{ wordBreak: "break-all" }}>{short}</code>
                    <span className="small muted" style={{ wordBreak: "break-all" }}>→ {l.target}</span>
                    {Object.keys(s.refs).length > 0 && <span className="small muted">유입: {Object.entries(s.refs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(" · ")}</span>}
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    <CopyButton text={short} />
                    <form action={deleteTrackLinkAction}>
                      <input type="hidden" name="planItemId" value={planItemId} />
                      <input type="hidden" name="code" value={l.code} />
                      <button className="btn sm warn" type="submit">지우기</button>
                    </form>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <form action={createTrackLinkAction} className="grid" style={{ gap: 8 }}>
          <input type="hidden" name="planItemId" value={planItemId} />
          <label className="small">보낼 주소 (예: 포트폴리오, 블로그 글, 브랜드 이벤트 페이지)<input name="target" required maxLength={2000} placeholder="https://" inputMode="url" /></label>
          <div className="row">
            <label className="small" style={{ flex: "1 1 140px" }}>어디에 넣나요
              <select name="placement" defaultValue="bio">
                <option value="bio">프로필 링크</option>
                <option value="story">스토리 링크 스티커</option>
                <option value="other">기타</option>
              </select>
            </label>
            <label className="small" style={{ flex: "2 1 180px" }}>이름 (선택)<input name="label" maxLength={40} placeholder="예: 12월 블로그 후기" /></label>
          </div>
          <SubmitButton className="btn" pendingText="만드는 중…">짧은 링크 만들기</SubmitButton>
        </form>
      </section>
    </details>
  );
}
