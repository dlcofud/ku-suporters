export const metadata = { title: "개인정보처리방침 · 서포트랩" };

/** Meta 앱 게시에 필요한 공개 페이지. 로그인 없이 볼 수 있다 */
export default function PrivacyPage() {
  return (
    <>
      <header>
        <span className="eyebrow">서포트랩</span>
        <h1>개인정보처리방침</h1>
        <p className="muted small">시행일 2026년 11월 29일</p>
      </header>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>모으는 정보</h2>
        <ul className="clean">
          <li>계정 정보: 로그인에 쓰는 이름(닉네임)과 식별자</li>
          <li>사용자가 직접 넣은 내용: 지원하는 서포터즈 공고, 지원서 답변, 활동 기록, 계정 정체성 찾기 답변</li>
          <li>Instagram을 공식 연결한 경우: Instagram 계정 ID와 사용자 이름, 프로필(이름·소개·웹사이트·프로필 사진), 게시물과 공개 지표, 연결용 액세스 토큰</li>
        </ul>
      </section>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>쓰는 곳</h2>
        <ul className="clean">
          <li>지원서 작성 도움, 콘텐츠 기획, 업로드 성과 분석 같은 서포트랩 기능을 제공하는 데만 써요.</li>
          <li>Instagram 정보는 사용자 본인 화면에 프로필과 성과를 보여 주는 데만 쓰고, 광고나 판매에 쓰지 않아요.</li>
          <li>제3자에게 팔거나 넘기지 않아요. AI 분석이 필요할 때는 해당 요청 내용만 AI 처리 서비스로 보내요.</li>
        </ul>
      </section>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>보관과 삭제</h2>
        <ul className="clean">
          <li>정보는 서비스 데이터베이스(Supabase)에 보관하고, 액세스 토큰은 서버에서만 다뤄요.</li>
          <li>계정 관리 화면의 <b>공식 연결 끊기</b>를 누르면 Instagram 토큰이 바로 지워져요.</li>
          <li>모든 데이터 삭제는 <a href="/data-deletion">데이터 삭제 안내</a>를 따라 요청할 수 있어요.</li>
        </ul>
      </section>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>문의</h2>
        <p>서비스 안의 <a href="/feedback">의견 보내기</a>로 연락해 주세요.</p>
      </section>
    </>
  );
}
