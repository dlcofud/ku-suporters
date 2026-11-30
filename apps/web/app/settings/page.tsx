import { requireUser, rolesOf } from "@/lib/session";
import { credentialsAction, logout, nicknameAction, addRoleAction, removeRoleAction } from "@/lib/actions";
import { loadRoleConfig, envRoleLists } from "@/lib/roles";
import { SubmitButton } from "@/components/Pending";

const SAVED: Record<string, string> = { id: "아이디와 비밀번호를 정했어요. 이제 다른 기기에서도 로그인할 수 있어요.", pw: "비밀번호를 바꿨어요.", nick: "닉네임을 바꿨어요.", role: "권한을 줬어요. 그 사람이 새로고침하면 메뉴가 바뀌어요.", unrole: "권한을 뺐어요." };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const isAdmin = (await rolesOf(user)).includes("admin");
  const cfg = isAdmin ? await loadRoleConfig() : undefined;
  const env = envRoleLists();
  const rows = cfg
    ? (["admin", "team"] as const).map((role) => {
        const fromEnv = [...(role === "admin" ? env.admins : env.team)];
        const added = (role === "admin" ? cfg.admins : cfg.team).filter((x) => !fromEnv.includes(x));
        return { role, ids: [...fromEnv.map((id) => ({ id, env: true })), ...added.map((id) => ({ id, env: false }))] };
      })
    : [];
  return (
    <>
      <header className="grid" style={{ gap: 4 }}>
        <span className="eyebrow">{user.nickname}</span>
        <h1>계정 설정</h1>
      </header>
      {saved && SAVED[saved] && <p className="note ok" role="status" style={{ margin: 0 }}>{SAVED[saved]}</p>}
      {error && <p className="note warn" role="alert" style={{ margin: 0 }}>{error}</p>}
      <section className="grid g2" style={{ alignItems: "start" }}>
        <form action={credentialsAction} className={user.loginId ? "card" : "card hi"}>
          {user.loginId ? (
            <>
              <h2>비밀번호 바꾸기</h2>
              <p className="small muted" style={{ margin: 0 }}>아이디: <b>{user.loginId}</b></p>
              <input type="text" name="username" value={user.loginId} autoComplete="username" readOnly hidden />
              <label>지금 비밀번호<input type="password" name="current" required autoComplete="current-password" /></label>
            </>
          ) : (
            <>
              <h2>아이디·비밀번호 정하기</h2>
              <p className="small muted" style={{ margin: 0 }}>닉네임만으로 시작한 계정이에요. 아이디와 비밀번호를 정해야 로그아웃한 뒤나 다른 기기에서 다시 들어올 수 있어요.</p>
              <label>아이디<input type="text" name="loginId" required minLength={4} maxLength={20} pattern="[A-Za-z][A-Za-z0-9_]{3,19}" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="영문 소문자로 시작, 4~20자" /></label>
            </>
          )}
          <label>새 비밀번호<input type="password" name="password" required minLength={8} maxLength={64} autoComplete="new-password" placeholder="영문+숫자 8자 이상" /></label>
          <label>새 비밀번호 확인<input type="password" name="password2" required minLength={8} maxLength={64} autoComplete="new-password" /></label>
          <SubmitButton pendingText="저장하는 중…">{user.loginId ? "비밀번호 바꾸기" : "아이디·비밀번호 정하기"}</SubmitButton>
        </form>
        <div className="grid" style={{ gap: 12 }}>
          <form action={nicknameAction} className="card">
            <h2>닉네임</h2>
            <label>화면에 보이는 이름<input type="text" name="nickname" defaultValue={user.nickname} required maxLength={20} /></label>
            <SubmitButton className="btn" pendingText="저장하는 중…">닉네임 바꾸기</SubmitButton>
          </form>
          <form action={logout} className="card">
            <h2>로그아웃</h2>
            <p className="small muted" style={{ margin: 0 }}>{user.loginId ? "다음에 아이디와 비밀번호로 다시 들어오면 돼요." : "아이디·비밀번호를 정하지 않고 로그아웃하면 이 계정으로 다시 들어올 수 없어요."}</p>
            <button className="btn warn" type="submit" style={{ alignSelf: "flex-start" }}>로그아웃</button>
          </form>
        </div>
      </section>
      {isAdmin && (
        <section id="roles" className="card">
          <h2>권한 관리 <span className="tag k-hl">관리자만 보여요</span></h2>
          <p className="small muted" style={{ margin: 0 }}>
            <b>관리자</b>는 합격 경험 검수·크레딧 지급·자료 내려받기를, <b>팀</b>은 후기 분석과 트렌드 자료(릴스 형식) 관리를 할 수 있어요. 관리자는 팀 권한도 같이 가져요.
            가입한 아이디만 넣을 수 있고, 서버 설정에 적힌 아이디와 내 관리자 권한은 여기서 뺄 수 없어요.
          </p>
          <div className="grid g2" style={{ gap: 12, alignItems: "start" }}>
            {rows.map((r) => (
              <div key={r.role} className="grid" style={{ gap: 6 }}>
                <b>{r.role === "admin" ? "관리자" : "팀"} · {r.ids.length}명</b>
                {r.ids.length === 0 && <span className="small muted">아직 없어요</span>}
                <ul className="role-list">
                  {r.ids.map((x) => (
                    <li key={x.id}>
                      <span>{x.id}{x.id === user.loginId?.toLowerCase() ? " (나)" : ""}</span>
                      {x.env ? (
                        <span className="tag thin-tag" title="서버 환경 변수에 있는 아이디">서버 설정</span>
                      ) : r.role === "admin" && x.id === user.loginId?.toLowerCase() ? null : (
                        <form action={removeRoleAction}>
                          <input type="hidden" name="loginId" value={x.id} />
                          <input type="hidden" name="role" value={r.role} />
                          <SubmitButton className="btn sm warn" pendingText="빼는 중…">빼기</SubmitButton>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <form action={addRoleAction} className="row">
            <input type="text" name="loginId" required minLength={4} maxLength={20} autoCapitalize="none" spellCheck={false} placeholder="가입한 아이디" aria-label="권한을 줄 아이디" style={{ flex: "1 1 160px" }} />
            <select name="role" aria-label="권한" defaultValue="team">
              <option value="team">팀</option>
              <option value="admin">관리자</option>
            </select>
            <SubmitButton className="btn" pendingText="주는 중…">권한 주기</SubmitButton>
          </form>
          {cfg?.at && <span className="small muted">마지막 변경: {new Date(cfg.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {cfg.by}</span>}
        </section>
      )}
    </>
  );
}
