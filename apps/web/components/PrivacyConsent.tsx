"use client";

import { useRef } from "react";

/**
 * 회원가입 개인정보 수집·이용 동의 (필수).
 * 다른 사이트처럼 한 줄 체크 + 오른쪽 '보기' → 팝업에서 항목·목적·보유 기간 표를 보여 준다.
 * 팝업의 '동의' 버튼을 누르면 체크된다. 체크 여부는 서버(signup)에서도 다시 확인한다.
 */
export function PrivacyConsent() {
  const box = useRef<HTMLInputElement>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  return (
    <div className="consent-row">
      <label className="check">
        <input ref={box} type="checkbox" name="privacyAgree" required />
        <span>개인정보 수집·이용 동의 <b className="req">(필수)</b></span>
      </label>
      <button type="button" className="consent-view" onClick={() => dlg.current?.showModal()} aria-haspopup="dialog">보기</button>

      <dialog ref={dlg} className="consent-dlg" aria-labelledby="consent-title" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
        <div className="consent-in">
          <div className="row between">
            <h3 id="consent-title">개인정보 수집·이용 동의 (필수)</h3>
            <button type="button" className="consent-x" aria-label="닫기" onClick={() => dlg.current?.close()}>✕</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>서포트랩은 회원가입과 서비스 제공을 위해 아래와 같이 개인정보를 수집·이용해요.</p>
          <table className="consent-table">
            <thead><tr><th>수집 항목</th><th>이용 목적</th><th>보유 기간</th></tr></thead>
            <tbody>
              <tr><td>아이디, 비밀번호(암호화 저장), 닉네임</td><td>회원 확인·로그인, 크레딧 지급, 서비스 제공</td><td><b>회원 탈퇴 또는 삭제 요청 시까지</b></td></tr>
            </tbody>
          </table>
          <p className="small muted" style={{ margin: 0 }}>동의를 거부할 수 있지만, 거부하면 회원가입을 할 수 없어요. 자세한 내용은 <a href="/privacy" target="_blank" rel="noreferrer">개인정보처리방침</a>을 확인해 주세요.</p>
          <button type="button" className="btn pri" onClick={() => { if (box.current) box.current.checked = true; dlg.current?.close(); }}>동의하고 닫기</button>
        </div>
      </dialog>
    </div>
  );
}
