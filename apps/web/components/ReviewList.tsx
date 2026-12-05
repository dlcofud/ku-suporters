/** 검토 결과: 만든 AI와 다른 역할의 AI가 따로 짚은 것 (확인된 문제 / 확인 필요 / 고치면 더 좋음을 섞지 않음) */
export type ReviewIssue = { level: "error" | "doubt" | "idea"; where: string; text: string };
const LABEL = { error: "확인된 문제", doubt: "확인 필요", idea: "고치면 더 좋음" } as const;

export function ReviewList({ issues }: { issues: ReviewIssue[] }) {
  if (!issues.length) return null;
  return (
    <div className="review-list" role="status">
      <b className="small">🔍 따로 검토한 결과</b>
      <ul>
        {issues.map((x, i) => (
          <li key={i} className={`rv-${x.level}`}>
            <span className="tag thin-tag">{LABEL[x.level]}</span> {x.where && <b className="small">{x.where}</b>} <span className="small">{x.text}</span>
          </li>
        ))}
      </ul>
      <span className="small muted">고칠지는 직접 판단해 주세요. 검토는 짚기만 하고 글을 바꾸지 않아요.</span>
    </div>
  );
}
