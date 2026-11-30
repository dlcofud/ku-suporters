import { redirect } from "next/navigation";
import { trends } from "@supportlab/core";
import { requireUser } from "@/lib/session";
import { repo } from "@/lib/repo";
import { canCurate } from "@/lib/reels";
import { loadHashtags } from "@/lib/hashtags";
import { rejectReelAction, reviewReelAction, saveHashtagsAction } from "@/lib/actions";
import { SubmitButton } from "@/components/Pending";
import { ReelLibUploader } from "@/components/ReelLibUploader";

export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const VIA: Record<string, string> = { auto: "AI 두 번 일치", "ai-judge": "AI 판정", human: "사람 확인" };

function Cuts({ cuts }: { cuts: number[] }) {
  return (
    <div className="cuts" aria-label="컷 길이">
      {cuts.map((c, i) => (
        <i key={i} style={{ flex: c }} title={`${i + 1}컷 ${c}초`}>{c.toFixed(1)}</i>
      ))}
    </div>
  );
}

function Label({ l }: { l: trends.ReelLabel }) {
  return (
    <dl className="small ex-dl" style={{ margin: 0 }}>
      <dt>첫 장면</dt>
      <dd>{trends.HOOK_LABEL[l.hookType]} · {l.hook}</dd>
      <dt>자막</dt>
      <dd>{trends.TEXT_POS_LABEL[l.textPos]} · {l.textStyle}</dd>
      <dt>흐름</dt>
      <dd>{l.structure}</dd>
      <dt>예시</dt>
      <dd>“{l.example}”</dd>
    </dl>
  );
}

export default async function TrendLibPage() {
  const me = await requireUser();
  if (!(await canCurate(me))) redirect("/forbidden?need=team");
  const [entries, topics] = await Promise.all([repo.listReelEntries(), loadHashtags()]);
  const check = entries.filter((e) => e.status === "needs-human" || e.status === "pending");
  const lib = entries.filter((e) => e.status === "approved");
  const rejected = entries.filter((e) => e.status === "rejected").length;

  return (
    <>
      <header className="grid" style={{ gap: 4 }}>
        <span className="eyebrow">팀 · 콘텐츠 만들기의 ‘요즘 트렌드’에 들어갈 자료</span>
        <h1>트렌드 자료</h1>
        <p className="lede" style={{ margin: 0 }}>
          요즘 릴스를 화면 녹화로 올리면 AI가 형식을 뽑아 라이브러리에 넣고, 주제별 커뮤니티 해시태그는 X 말투 검색에 함께 쓰여요.
        </p>
      </header>

      <section className="card hi grid" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>① 요즘 릴스 올리기</h2>
        <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>X 말투 검색이나 인스타에서 조회수 잘 나온 릴스를 찾아요</li>
          <li>휴대폰 화면 녹화로 처음부터 끝까지 한 번 재생해요</li>
          <li>여기 올리면 컷 길이를 재고, AI가 두 번 따로 형식을 읽어 같으면 바로 라이브러리에 넣어요. 다르면 AI가 판정하고, 그래도 안 되면 아래 ‘확인 필요’로 와요</li>
        </ol>
        <ReelLibUploader />
      </section>

      {check.length > 0 && (
        <section className="grid" style={{ gap: 10 }}>
          <h2 style={{ margin: 0 }}>② 확인 필요 {check.length}건</h2>
          {check.map((e) => {
            const l = e.final ?? (e.a?.ok ? e.a.label : e.b?.ok ? e.b.label : undefined);
            const errs = [e.a, e.b, e.judge].filter((x) => x && !x.ok).map((x) => (x as { error: string }).error);
            return (
              <form key={e.id} action={reviewReelAction} className="card warn grid" style={{ gap: 8 }}>
                <input type="hidden" name="id" value={e.id} />
                <div className="row between">
                  <span className="small muted">{when(e.createdAt)} · {e.durationSec}초 · 컷 {e.cuts.length}개{e.sourceUrl && <> · <a href={e.sourceUrl} target="_blank" rel="noreferrer">원본 ↗</a></>}</span>
                </div>
                <Cuts cuts={e.cuts} />
                {errs.length > 0 && <p className="small note warn" style={{ margin: 0 }}>{errs.join(" / ")}</p>}
                {e.a?.ok && e.b?.ok && <p className="small" style={{ margin: 0 }}>AI 두 라벨이 다른 곳: {trends.labelDiff(e.a.label, e.b.label).join(", ")}</p>}
                {l ? (
                  <>
                    <div className="grid g2">
                      <label>형식 이름<input type="text" name="name" defaultValue={l.name} maxLength={20} /></label>
                      <label>예시 자막<input type="text" name="example" defaultValue={l.example} maxLength={60} /></label>
                      <label>첫 장면<input type="text" name="hook" defaultValue={l.hook} maxLength={140} /></label>
                      <label>자막 방식<input type="text" name="textStyle" defaultValue={l.textStyle} maxLength={120} /></label>
                    </div>
                    <label>흐름<input type="text" name="structure" defaultValue={l.structure} maxLength={160} /></label>
                  </>
                ) : (
                  <p className="small muted" style={{ margin: 0 }}>AI 라벨이 없어요. 거절하고 다시 올려 주세요.</p>
                )}
                <div className="row" style={{ gap: 8 }}>
                  {l && <SubmitButton className="btn pri sm" pendingText="저장 중…">고쳐서 넣기</SubmitButton>}
                  <SubmitButton className="btn sm" formAction={rejectReelAction} pendingText="빼는 중…">빼기</SubmitButton>
                </div>
              </form>
            );
          })}
        </section>
      )}

      <section className="grid" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>③ 릴스 형식 라이브러리 {lib.length}개 {rejected > 0 && <span className="small muted">· 뺀 것 {rejected}개</span>}</h2>
        {lib.length === 0 && <p className="small muted" style={{ margin: 0 }}>아직 없어요. 위에서 요즘 릴스를 올리면 콘텐츠 만들기의 형식 카드 맨 앞에 ‘요즘’으로 나와요.</p>}
        <div className="grid g2">
          {lib.map((e) => (
            <form key={e.id} action={rejectReelAction} className="card grid" style={{ gap: 6 }}>
              <input type="hidden" name="id" value={e.id} />
              <div className="row between">
                <b>{e.final!.name}</b>
                <span className="small muted">{VIA[e.via ?? ""] ?? ""}</span>
              </div>
              <span className="small">{e.final!.desc}</span>
              <Cuts cuts={e.cuts} />
              <Label l={e.final!} />
              <div className="row between">
                <span className="small muted">{when(e.createdAt)}{e.sourceUrl && <> · <a href={e.sourceUrl} target="_blank" rel="noreferrer">원본 ↗</a></>}</span>
                <SubmitButton className="btn sm" pendingText="빼는 중…">빼기</SubmitButton>
              </div>
            </form>
          ))}
        </div>
      </section>

      <form action={saveHashtagsAction} className="card grid" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>④ 커뮤니티 해시태그</h2>
        <p className="small" style={{ margin: 0 }}>
          한 줄에 한 주제: <code>주제: #해시태그 #해시태그</code>. 사용자가 X 말투 검색에서 그 주제(비슷한 말 포함)를 찾으면, 이 해시태그가 달린 글도 같이 가져와 위로 올려요.
          X에서 실제로 글이 꾸준히 올라오는 태그인지 한 번 확인하고 넣어 주세요.
        </p>
        <textarea name="lines" defaultValue={trends.formatHashtagLines(topics)} style={{ minHeight: 160, fontFamily: "inherit" }} />
        <div className="row" style={{ gap: 8 }}>
          <SubmitButton className="btn pri sm" pendingText="저장 중…">저장</SubmitButton>
          <span className="small muted">주제 {topics.length}개 · 태그는 한글·영문·숫자 2~20자</span>
        </div>
      </form>
    </>
  );
}
