export const metadata = { title: "데이터 삭제 안내 · 서포트랩" };

/** Meta 앱 설정의 "데이터 삭제 URL"로 넣는 공개 페이지 */
export default function DataDeletionPage() {
  return (
    <>
      <header>
        <span className="eyebrow">서포트랩</span>
        <h1>데이터 삭제 안내</h1>
      </header>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>Instagram 연결 정보만 지우기</h2>
        <ol>
          <li>서포트랩에 로그인해 <b>계정 관리</b>로 가요.</li>
          <li><b>공식 연결 끊기</b>를 눌러요. Instagram 액세스 토큰과 연결 정보가 바로 지워져요.</li>
          <li>Instagram 앱의 설정 → 앱 및 웹사이트에서 서포트랩 접근 권한도 제거할 수 있어요.</li>
        </ol>
      </section>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>모든 데이터 지우기</h2>
        <p>
          서비스 안의 <a href="/feedback">의견 보내기</a>에 &quot;데이터 삭제 요청&quot;이라고 남겨 주세요. 확인 후 7일 안에 계정과 지원서, 활동 기록,
          Instagram 정보를 모두 지우고 결과를 알려 드려요.
        </p>
      </section>
    </>
  );
}
