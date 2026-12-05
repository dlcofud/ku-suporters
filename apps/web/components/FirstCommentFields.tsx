/** 예약 게시 폼에 넣는 '첫 댓글 자동 달기' 칸 (릴스·캐러셀·이미지 공통). 서버·클라이언트 어디서나 쓸 수 있게 훅 없이 */
export function FirstCommentFields({ connected }: { connected: boolean }) {
  return (
    <details className="fc-fields">
      <summary className="small"><b>💬 첫 댓글 자동 달기</b> <span className="muted">(선택) 해시태그·추가 설명·추적 링크 안내를 댓글로</span></summary>
      <textarea name="firstComment" maxLength={2200} placeholder={"예: 더 자세한 후기는 프로필 링크에 있어요 👆\n#서포터즈 #대학생"} style={{ minHeight: 80 }} />
      <label className="small">언제
        <select name="commentDelay" defaultValue="0">
          <option value="0">게시되자마자</option>
          <option value="5">5분 뒤</option>
          <option value="30">30분 뒤</option>
          <option value="60">1시간 뒤</option>
        </select>
      </label>
      {connected && <span className="small muted">처음 쓰면 SNS → 계정 관리에서 인스타를 한 번 다시 연결해 주세요 (댓글 권한).</span>}
    </details>
  );
}
