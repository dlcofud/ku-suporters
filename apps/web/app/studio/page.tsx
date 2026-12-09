import { Fragment } from "react";
import Link from "next/link";
import { requireUser, currentActivity } from "@/lib/session";
import { repo } from "@/lib/repo";
import { GuideVideo } from "@/components/GuideVideo";
import { ShootMode } from "@/components/ShootMode";
import { ClipUploader } from "@/components/ClipUploader";
import { ShootForm } from "@/components/ShootForm";
import { captionAction, saveCaptionAction, uploadClipsAction, renderAction, scheduleAction, runTickNowAction, cancelPostAction, applySuggestionAction } from "@/lib/actions";
import { CardStudio } from "@/components/CardStudio";
import { PostStudio } from "@/components/PostStudio";
import { BlogStudio } from "@/components/BlogStudio";
import { DirectionPanel } from "@/components/DirectionPanel";
import { FirstCommentFields } from "@/components/FirstCommentFields";
import { TrackLinks } from "@/components/TrackLinks";
import { imgPath } from "@/lib/publicUrl";
import { CopyButton } from "@/components/CopyButton";
import { llmStatus, aiPipeline } from "@/lib/llm";
import { content, trends } from "@supportlab/core";
import { xTrendsOn } from "@/lib/xtrends";
import { libraryFormats } from "@/lib/reels";
import { fmtLabel, md } from "@/lib/format";
import { SubmitButton, PendingNote } from "@/components/Pending";

const ERR: Record<string, string> = {
  font: "자막용 한글 글꼴을 찾지 못했어요. 서버의 CAPTION_FONT_FILE 환경 변수에 글꼴 경로를 넣어 주세요.",
  noclips: "편집할 영상이 없어요. 장면별 영상을 먼저 올려 주세요.",
  render: "영상 편집에 실패했어요. 서버에 ffmpeg가 설치되어 있는지 확인해 주세요.",
};
const STATUS: Record<string, string> = { scheduled: "예약됨", container_created: "인스타 처리 중", ready: "게시 대기", commenting: "게시됨 · 댓글 대기", published: "게시 완료", failed: "실패", canceled: "취소됨" };

/** 지나온 단계는 접어 둔다: 제목 줄만 보이고 누르면 펼쳐진다 */
function FoldHead({ title, note }: { title: string; note?: string }) {
  return <summary className="card fold-head"><b>{title}</b>{note ? <span className="small muted">{note}</span> : null}</summary>;
}

export const maxDuration = 60; // 영상 편집에 시간이 걸린다

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ item?: string; error?: string; made?: string; note?: string; cap?: string; ask?: string; saved?: string; tick?: string; scheduled?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const act = await currentActivity(user.id);
  if (!act?.plan) return <div className="card"><h1>먼저 업로드 일정을 만들어 주세요</h1><Link className="btn pri" href="/calendar">업로드 일정 만들기</Link></div>;
  const contents = act.plan.items.filter((i) => i.kind === "content");
  const item = contents.find((i) => i.id === sp.item) ?? contents.find((i) => i.status !== "past") ?? contents[0]!;
  const scenes = await repo.getScenes(user.id, item.id);
  const clips = (await repo.listClips(user.id, item.id)).map((c) => ({ id: c.id, path: c.storageKey, durationSec: c.durationSec, hasAudio: c.hasAudio, sceneIndex: c.sceneIndex }));
  const match = scenes ? content.matchClips(scenes, clips) : undefined;
  const renders = await repo.listRenders(user.id, item.id);
  const posts = (await repo.listPosts(user.id)).filter((p) => p.planItemId === item.id);
  const draft = scenes ? content.draftCaption({ title: item.title, product: item.product ?? act.name.split(" ")[0] ?? "" }, scenes, ["서포터즈", act.name.split(" ")[0] ?? "", "대학생"]) : "";
  const caption = item.caption || draft;
  const ai = llmStatus();
  const pipe = aiPipeline();
  // 기본 게시 시각: 일정 날짜 오후 9시. 이미 지났으면 지금부터 1시간 뒤 (한국 시간)
  const planned = new Date(`${item.date}T21:00:00+09:00`).getTime();
  const at = new Date(Math.max(planned, Date.now() + 3600_000) + 9 * 3600_000);
  const defaultAt = at.toISOString().slice(0, 16);
  const stepNow = renders.length ? 3 : match?.matches.some((m) => m.clip) ? 2 : scenes ? 1 : 0;
  const shotDone = !!renders.length || !!match?.ready; // 모든 장면을 올렸거나 이미 편집했으면 촬영 단계는 지나감
  const scheduled = posts.some((p) => p.status !== "canceled");
  const headSection = (
    <>
      <header>
        <span className="eyebrow">콘텐츠 만들기</span>
        <h1>{md(item.date)} {fmtLabel(item.format)} · {item.title}</h1>
      </header>
      {sp.error && <div className="note warn">{ERR[sp.error] ?? sp.error}</div>}
      <nav className="row" aria-label="콘텐츠 선택">
        {contents.map((c) => (
          <Link key={c.id} href={`/studio?item=${c.id}`} className={c.id === item.id ? "btn pri" : "btn"}>{md(c.date)} {fmtLabel(c.format)}</Link>
        ))}
      </nav>

      <form action={applySuggestionAction} className="row small fmt-switch">
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="back" value="studio" />
        <span className="muted">이 날 형식</span>
        {(["reels", "cardnews", "post", "blog"] as const).map((f) => (
          <button key={f} type="submit" name="to" value={f} className={`fmt-pill ${item.format === f ? "on" : ""}`} disabled={item.format === f} aria-pressed={item.format === f}>{fmtLabel(f)}</button>
        ))}
      </form>
      {sp.scheduled && <div className="note small" role="status">✓ 예약했어요. 아래 예약 현황에서 확인할 수 있어요.</div>}
    </>
  );
  const postsSection = (
    <>
      {posts.length > 0 && (
        <section id="posts" className="card">
          <div className="row between">
            <h2>예약 현황</h2>
            {user.ig && <form action={runTickNowAction}><input type="hidden" name="planItemId" value={item.id} /><SubmitButton className="btn" pendingText="확인하는 중…">지금 상태 확인</SubmitButton></form>}
          </div>
          {sp.tick && <div className="note small" role="status">✓ {sp.tick}</div>}
          <table>
            <thead><tr><th>게시 시각</th><th>상태</th><th>기록</th><th /></tr></thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id}>
                  <td>{new Date(p.publishAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</td>
                  <td><span className={`tag ${p.status === "published" || p.status === "commenting" ? "k-post" : p.status === "failed" ? "k-dead" : "k-reels"}`}>{STATUS[p.status]}</span></td>
                  <td className="small muted">{p.log.map((l) => l.message).join(" → ")}{p.firstComment && <><br />💬 첫 댓글 {p.firstComment.status === "done" ? "달림" : p.firstComment.status === "failed" ? `실패 · ${p.firstComment.error ?? ""}` : `예약 (${p.firstComment.delayMin ? `게시 ${p.firstComment.delayMin}분 뒤` : "게시 직후"})`}</>}</td>
                  <td>{p.status !== "published" && p.status !== "canceled" && p.status !== "failed" && <form action={cancelPostAction}><input type="hidden" name="postId" value={p.id} /><button className="btn warn" type="submit">{p.status === "commenting" ? "댓글 취소" : "취소"}</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
  const fmt = item.format ?? "reels";
  if (fmt === "cardnews" || fmt === "post" || fmt === "blog") {
    const urls = (keys: string[] = []) => keys.map((k) => ({ key: k, url: imgPath(k) }));
    const aiLabel = ai.mode === "demo" ? "AI가 연결되지 않아 기본 틀로 만들어요." : `${ai.label}가 만들어요 · 20~40초`;
    const schedule = { defaultAt, demo: !user.ig };
    const brand = act.name.split(" ")[0] ?? "";
    return (
      <Fragment key={item.id}>
        {headSection}
        <section className="card">
          <p className="small muted" style={{ margin: 0 }}>{item.purpose}</p>
        </section>
        {fmt === "cardnews" && (
          <CardStudio
            planItemId={item.id}
            title={item.title}
            product={item.product ?? brand}
            handle={user.ig?.username ? `@${user.ig.username}` : undefined}
            aiLabel={aiLabel}
            initial={{ deck: item.card?.deck, notes: item.card?.notes ?? item.idea ?? "", photos: urls(item.card?.photoKeys), images: urls(item.card?.imageKeys), caption: item.caption || item.card?.deck.caption || "" }}
            schedule={schedule}
          />
        )}
        {fmt === "post" && (
          <PostStudio
            planItemId={item.id}
            aiLabel={aiLabel}
            handle={user.ig?.username ? `@${user.ig.username}` : undefined}
            initial={{
              mode: item.photo?.mode ?? "photo",
              photos: urls(item.photo?.photoKeys),
              pick: item.photo?.pick ?? 0,
              headline: item.photo?.headline ?? "",
              sub: item.photo?.sub ?? "",
              body: item.photo?.body ?? "",
              position: item.photo?.position ?? "bottom",
              themeId: item.photo?.themeId ?? "paper",
              image: item.photo?.imageKey ? { key: item.photo.imageKey, url: imgPath(item.photo.imageKey) } : undefined,
              images: item.photo?.imageKeys ? urls(item.photo.imageKeys) : undefined,
              caption: item.caption ?? "",
              experience: item.idea ?? "",
            }}
            schedule={schedule}
          />
        )}
        {fmt === "blog" && (
          <BlogStudio
            planItemId={item.id}
            aiLabel={ai.mode === "demo" ? "AI가 연결되지 않아 빈칸이 있는 기본 틀로 만들어요." : `${ai.label}가 사진까지 보고 써요 · 30초~1분`}
            initial={{
              draft: item.blog?.draft,
              mission: item.blog?.mission ?? { keyword: item.product ?? brand, ...content.BLOG_DEFAULT, adLine: content.defaultAdLine(act.name, brand) },
              photos: urls(item.blog?.photoKeys),
              experience: item.idea ?? "",
            }}
          />
        )}
        {fmt !== "blog" && postsSection}
        <TrackLinks userId={user.id} planItemId={item.id} saved={sp.saved === "link"} />
      </Fragment>
    );
  }
  // key: 다른 게시물로 바꾸면 화면 전체를 새로 그려, 앞 게시물에 입력하던 값이 남지 않게 한다
  return (
    <Fragment key={item.id}>
      {headSection}

      <section className="card">
        <div className="steps">
          {["참고 자료", "촬영·업로드", "자동 편집", "캡션·게시"].map((label, i) => (
            <span key={label} className={`step ${i === stepNow ? "on" : ""}`}><b>{i + 1}</b>{label}</span>
          ))}
        </div>
        <p className="small muted" style={{ margin: 0 }}>{item.purpose}</p>
      </section>

      <details className="shoot-details" open={!scenes}>
        <FoldHead title="① 참고 자료 넣고 촬영 가이드 받기" note={scenes ? "다시 만들려면 펼치세요" : undefined} />
        <ShootForm
          planItemId={item.id}
          product={item.product ?? act.name.split(" ")[0] ?? ""}
          idea={item.idea ?? ""}
          links={item.shoot?.refLinks.join("\n") ?? ""}
          script={item.shoot?.script ?? ""}
          subject={item.shoot?.subject ?? ""}
          hasPlan={!!scenes}
          aiLabel={ai.mode === "demo" ? "AI가 연결되지 않아 기본 장면 틀로 만들어요." : `${pipe.analyze === pipe.plan ? pipe.plan : `${pipe.analyze} 분석 → ${pipe.plan}`}가 만들어요 · 20~60초`}
          pipeline={pipe}
          answers={item.shoot?.styleAnswers}
          refNotes={item.shoot?.refNotes}
          formats={[...(await libraryFormats()), ...trends.REEL_FORMATS].map((f) => ({ id: f.id, name: f.name, desc: f.desc, hook: f.hook, fit: f.fit, example: f.example, cuts: f.cuts, fresh: f.id.startsWith(trends.LIB_PREFIX) }))}
          trendKeywords={[...new Set([item.shoot?.trendKeywords ?? [], act.accountKit?.lab?.brew?.word ? [trends.splitCompound(act.accountKit.lab.brew.word).join(" ")] : [], item.product ? [item.product] : []].flat())].slice(0, 3)}
          xOn={xTrendsOn()}
          format={item.shoot?.format}
        />
      </details>

      {item.shoot?.analysis && (
        <details className="shoot-details" open={stepNow === 1}>
        <FoldHead title="참고 자료에서 읽은 것" note={stepNow === 1 ? undefined : "펼쳐서 보기"} />
        <section className="card">
          <div className="grid g2" style={{ gap: 8 }}>
            {[
              ["컷 리듬", item.shoot.analysis.pace],
              ["첫 장면", item.shoot.analysis.hook],
              ["자막 스타일", item.shoot.analysis.textStyle],
              ["분위기", item.shoot.analysis.mood],
              ["소리", item.shoot.analysis.sound],
              ["흐름", item.shoot.analysis.structure],
              ["음악 박자", item.shoot.analysis.bpm ? `약 ${item.shoot.analysis.bpm} BPM${item.shoot.analysis.cutOnBeat ? " · 박자에 맞춰 컷" : ""}` : ""],
              ["따라 할 것", item.shoot.analysis.keep?.join(" / ") ?? ""],
            ].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="small"><b>{k}</b> · {v}</div>
            ))}
          </div>
          {item.shoot.analysis.palette.length > 0 && (
            <div className="row small" style={{ gap: 6 }}>
              <b>색감</b>
              {item.shoot.analysis.palette.map((c) => <span key={c} className="swatch" style={{ background: c }} title={c} />)}
            </div>
          )}
          {item.shoot.by && (
            <p className="small muted" style={{ margin: 0 }}>
              {[item.shoot.by.analyze && `분석 ${item.shoot.by.analyze}`, item.shoot.by.plan && `기획·대본 ${item.shoot.by.plan}`, item.shoot.by.edit && `편집 연출 ${item.shoot.by.edit}`].filter(Boolean).join(" → ")}
            </p>
          )}
          {item.shoot.refLinks.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>참고: {item.shoot.refLinks.map((l, i) => <a key={l} href={l} target="_blank" rel="noreferrer">릴스 {i + 1}{" "}</a>)}</p>
          )}
        </section>
        </details>
      )}

      {scenes && match && (
        <details className="shoot-details" open={!shotDone}>
        <FoldHead title={`② 촬영·업로드 · ${match.matches.filter((m) => m.clip).length}/${scenes.length}장면 올림`} note={shotDone ? "다시 찍으려면 펼치세요" : undefined} />
        <form action={uploadClipsAction} className="card">
          <input type="hidden" name="planItemId" value={item.id} />
          <div className="row between"><h2>② 촬영 가이드 · 장면 {scenes.length}개 · {scenes.reduce((s2, x) => s2 + x.durationSec, 0)}초</h2><span className="small muted">장면마다 영상을 하나씩 찍어 올려 주세요. 조금 길게 찍으면 좋은 부분만 골라 써요. 가로·세로 모두 괜찮아요 (9:16으로 맞춰요).</span></div>
          {(() => {
            const guide = scenes.map((sc) => {
              const cam = sc.angle && sc.move ? { angle: sc.angle, move: sc.move } : content.camFromText(sc.how, sc.shot);
              return {
                index: sc.index,
                durationSec: sc.durationSec,
                shot: sc.shot,
                shotLabel: content.SHOT_LABEL[sc.shot],
                what: sc.what,
                onScreenText: sc.onScreenText,
                how: sc.how,
                line: sc.line,
                ...cam,
                camLabel: `${content.ANGLE_LABEL[cam.angle]} · ${content.MOVE_LABEL[cam.move]}`,
              };
            });
            return (
              <GuideVideo scenes={guide}>
                <ShootMode planItemId={item.id} scenes={guide} done={match.matches.filter((m) => m.clip).map((m) => m.scene.index)} />
              </GuideVideo>
            );
          })()}
          <div className="shotlist">
            {match.matches.map((m) => (
              <article key={m.scene.index} className="shot">
                <div className="row between">
                  <b>#{m.scene.index} · {m.scene.durationSec}초 · {content.SHOT_LABEL[m.scene.shot]}</b>
                  {m.clip ? <span className="tag k-post">올림 · {m.clip.durationSec.toFixed(1)}초</span> : <span className="tag">아직</span>}
                </div>
                <p style={{ margin: 0, fontWeight: 800 }}>{m.scene.what}</p>
                {m.scene.how && <p className="small" style={{ margin: 0 }}><b>찍는 법</b> {m.scene.how}</p>}
                {m.scene.line && <p className="small" style={{ margin: 0 }}><b>대사</b> “{m.scene.line}”</p>}
                <p className="small" style={{ margin: 0 }}><b>화면 자막</b> {m.scene.onScreenText}</p>
                {m.scene.props && <p className="small" style={{ margin: 0 }}><b>소품</b> {m.scene.props}</p>}
                {m.scene.light && <p className="small" style={{ margin: 0 }}><b>빛·색감</b> {m.scene.light}</p>}
                {m.scene.tip && <p className="small muted" style={{ margin: 0 }}>💡 {m.scene.tip}</p>}
                {m.problem && m.clip && <div className="small" style={{ color: "var(--warn)" }}>{m.problem}</div>}
                {repo.kind === "memory" && <input type="file" name={`scene_${m.scene.index}`} accept="video/*" aria-label={`${m.scene.index}번 장면 영상`} />}
              </article>
            ))}
          </div>
          {repo.kind === "memory" ? (
            <>
              <SubmitButton className="btn" pendingText="올리는 중…" style={{ alignSelf: "flex-start" }}>영상 올리기</SubmitButton>
              <PendingNote steps={["영상을 올리고 있어요", "영상 길이와 소리를 확인하고 있어요"]} hint="영상이 크면 1분 넘게 걸릴 수 있어요. 창을 닫지 말아 주세요." />
            </>
          ) : (
            <ClipUploader planItemId={item.id} scenes={match.matches.map((m) => ({ index: m.scene.index, label: content.SHOT_LABEL[m.scene.shot] }))} />
          )}
        </form>
        </details>
      )}

      {match && match.matches.some((m) => m.clip) && (
        <details className="shoot-details" open={!renders.length}>
        <FoldHead title={`③ 자동 편집${renders.length ? " · 완료" : ""}`} note={renders.length ? "다시 편집하려면 펼치세요" : undefined} />
        <form action={renderAction} className="card">
          <input type="hidden" name="planItemId" value={item.id} />
          <h2>③ 자동 편집</h2>
          <span className="small muted">장면마다 움직임·말소리를 재서 장면에 맞는 구간을 고르고, 아래 연출(자막 모양·장면 전환·확대·배경)대로 9:16 릴스 한 편으로 만들어요.{!match.ready && " 빠진 장면은 건너뛰어요."}</span>
          <DirectionPanel planItemId={item.id} scenes={(scenes ?? []).map((s) => ({ role: s.role, onScreenText: s.onScreenText, durationSec: s.durationSec }))} initial={item.direction} aiLabel={ai.mode === "demo" ? "(AI 미연결: 기본 연출)" : `${pipe.edit} · 10초 안팎`} />
          <div className="row">
            <label className="check"><input type="checkbox" name="captions" value="on" defaultChecked />화면 자막 넣기</label>
            <SubmitButton pendingText="편집하는 중…">{renders.length ? "다시 편집하기" : "편집하기"}</SubmitButton>
          </div>
          <PendingNote steps={["클립마다 움직임과 소리를 재고 있어요", "장면에 맞는 구간을 고르고 있어요", "배경·확대를 입히고 있어요", "장면 전환과 자막을 넣고 있어요", "릴스 한 편으로 이어 붙이고 있어요"]} hint="15초 릴스 기준 보통 20초~1분 걸려요." />
        </form>
        </details>
      )}

      {scenes && (
        <details className="shoot-details" open={stepNow === 3 && !scheduled || !!sp.cap || !!sp.ask || !!sp.saved}>
        <FoldHead title={`④ 캡션${item.caption ? " · 저장됨" : ""}`} note={stepNow < 3 ? "미리 써 둘 수 있어요" : scheduled ? "고치려면 펼치세요" : undefined} />
        <section id="caption" className="grid g2" style={{ alignItems: "start" }}>
          <form action={captionAction} className="card">
            <input type="hidden" name="planItemId" value={item.id} />
            <h2>캡션 쓰기</h2>
            <p className="small muted" style={{ margin: 0 }}>캡션은 내가 실제로 겪은 일로만 써요. 없는 경험이나 숫자는 넣지 않아요.</p>
            {sp.ask && <div className="note warn" role="status"><b>코치</b> · {sp.ask}</div>}
            <label>이 콘텐츠에 넣을 내 경험
              <textarea name="experience" defaultValue={item.idea ?? ""} maxLength={800} placeholder="예: 시험 기간에 도서관 가는 길마다 노이즈 캔슬링을 켰는데, 지하철 소음이 사라져서 단어 외우기가 편했어요." style={{ minHeight: 96 }} />
            </label>
            <SubmitButton className="btn" pendingText="캡션 쓰는 중…">{item.caption ? "캡션 다시 쓰기" : "캡션 쓰기"}</SubmitButton>
            <PendingNote steps={["내 경험을 읽고 있어요", "첫 줄을 고르고 있어요", "지어낸 숫자가 없는지 확인하고 있어요"]} />
          </form>
          <form action={saveCaptionAction} className="card">
            <input type="hidden" name="planItemId" value={item.id} />
            <div className="row between">
              <h2>캡션</h2>
              {sp.cap === "ai" && <span className="tag k-post">AI 초안</span>}
              {sp.saved && <span className="tag">저장됨</span>}
            </div>
            {sp.cap && sp.cap !== "ai" && sp.note && <p className="note small" style={{ margin: 0 }}>{sp.note}</p>}
            <textarea name="caption" defaultValue={caption} maxLength={2200} style={{ minHeight: 200 }} aria-label="캡션" />
            <div className="row">
              <SubmitButton className="btn" pendingText="저장하는 중…">고친 캡션 저장</SubmitButton>
              <CopyButton text={caption} />
            </div>
            <span className="small muted">마지막 문장은 내 말투로 한 번 고쳐 주세요. 저장한 캡션이 예약 게시에 들어가요.</span>
          </form>
        </section>
        </details>
      )}

      {renders.map((r, ri) => (
        <details key={r.id} className="shoot-details" open={ri === renders.length - 1 && !scheduled}>
        <FoldHead title={`${ri === renders.length - 1 ? "편집 결과" : "이전 편집"} · ${r.totalSec}초${ri === renders.length - 1 && scheduled ? " · 예약함" : ""}`} note="영상 보기·예약은 펼치세요" />
        <section className="grid g2" style={{ alignItems: "start" }}>
          <div className="card">
            <h2>편집 결과 · {r.totalSec}초</h2>
            <video src={`/api/media/${r.id}`} controls playsInline style={{ maxHeight: 480 }} />
          </div>
          <form action={scheduleAction} className="card">
            <input type="hidden" name="renderId" value={r.id} />
            <h2>예약 게시</h2>
            <label>캡션 (빈칸은 직접 채워 주세요)<textarea name="caption" defaultValue={caption} /></label>
            <label>게시 시각 (한국 시간)<input type="datetime-local" name="publishAt" defaultValue={defaultAt} required /></label>
            <FirstCommentFields connected={!!user.ig} />
            {!user.ig && <div className="note">인스타 계정을 연결하지 않아 <b>데모 게시</b>로 동작해요. 실제 게시는 <Link href="/account">SNS → 계정 관리</Link>에서 연결해 주세요.</div>}
            <SubmitButton pendingText="예약하는 중…">예약하기</SubmitButton>
          </form>
        </section>
        </details>
      ))}

      {postsSection}
      <TrackLinks userId={user.id} planItemId={item.id} saved={sp.saved === "link"} />
    </Fragment>
  );
}
