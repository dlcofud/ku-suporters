"use server";

import { loadCurated } from "./trends";
import * as sheet from "./sheet";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { autoReview } from "./autoreview";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { notice, skeleton, planner, account, content, publish, contribution, trends, apply, billing, credits } from "@supportlab/core";
import { payments, syncSubscription } from "./billing";
import { readFormFile, FormReadError } from "@supportlab/core/apply/node";
import { renderWithFfmpeg, probeWithFfmpeg, analyzeClipFeatures } from "@supportlab/core/content/node";
import { repo, files, newId, todayISO, type Activity } from "./repo";
import { ACT_COOKIE, requireUser, requireRole, currentActivity, startSession, endSession } from "./session";
import { auth } from "@supportlab/core";
import { hashPassword, verifyPassword } from "@supportlab/core/auth/node";
import { LoginIdTakenError } from "./repo";
import { fetchNotice, fetchImage, NoticeFetchError } from "./fetchNotice";
import { readImagesText, imageType, type OcrImage } from "./ocr";
import { manualMedia } from "./media";
import { getLLM, llmStatus } from "./llm";
import { publisherFor } from "./publisher";
import { publicBase, fixDemoUrls, imgPath, signKey } from "./publicUrl";
import { hit, clientIp, LIMITS } from "./ratelimit";
import { makeCode, checkTarget } from "./track";
import { loadRoleConfig, saveRoleConfig, envRoleLists } from "./roles";
import { ffmpegPath, captionFont } from "./ffmpeg";
import { withCredits, briefFor } from "./aiwork";
import { requireCurator } from "./reels";
import { saveHashtags } from "./hashtags";

const WORK_DIR = join(process.env.SUPPORTLAB_DATA_DIR || tmpdir(), "supportlab-work");

async function activityOrRedirect(userId: string, to = "/notice"): Promise<Activity> {
  const act = await currentActivity(userId);
  if (!act) redirect(to);
  return act;
}

/* ---------------- 가입 ---------------- */

/* ---------------- 가입 · 로그인 · 계정 ---------------- */

const throttle = new auth.LoginThrottle();
const back = (path: string, error: string, extra: Record<string, string> = {}) =>
  redirect(`${path}?${new URLSearchParams({ error, ...extra }).toString()}`);

export async function signup(formData: FormData) {
  // 가입 보너스 크레딧을 노린 계정 찍어내기 방지
  if (!hit(`signup:${await clientIp()}`, LIMITS.signupPerIpHour, 3600_000).ok) back("/", "같은 곳에서 가입이 너무 많아요. 한 시간 뒤에 다시 해 주세요.");
  const idCheck = auth.validateLoginId(String(formData.get("loginId") || ""));
  const keep = { id: String(formData.get("loginId") || "").slice(0, 20), nick: String(formData.get("nickname") || "").slice(0, 20) };
  if (!idCheck.ok) back("/", idCheck.error, keep);
  const loginId = (idCheck as { value: string }).value;
  const pw = String(formData.get("password") || "");
  const pwCheck = auth.validatePassword(pw, loginId);
  if (!pwCheck.ok) back("/", (pwCheck as { error: string }).error, keep);
  if (pw !== String(formData.get("password2") || "")) back("/", "비밀번호 확인이 달라요. 같은 비밀번호를 두 번 넣어 주세요.", keep);
  if (formData.get("privacyAgree") !== "on") back("/", "개인정보 수집·이용에 동의해야 가입할 수 있어요.", keep);
  const nickname = String(formData.get("nickname") || "").trim().slice(0, 20) || loginId;
  let userId: string;
  try {
    const user = await repo.createUser(nickname, { loginId, passwordHash: await hashPassword(pw) });
    userId = user.id;
  } catch (e) {
    if (e instanceof LoginIdTakenError) back("/", "이미 쓰고 있는 아이디예요. 다른 아이디를 정해 주세요.", keep);
    throw e;
  }
  await repo.ledger.grantSignupBonus(userId);
  await startSession(userId);
  redirect("/"); // 처음 왔으면 첫 화면이 "어떤 서포터즈에 지원하나요?"
}

export async function loginAction(formData: FormData) {
  const loginId = String(formData.get("loginId") || "").trim().toLowerCase();
  const pw = String(formData.get("password") || "");
  if (!loginId || !pw) back("/login", "아이디와 비밀번호를 넣어 주세요.", { id: loginId });
  // 여러 아이디를 돌려 가며 찍어 보는 것 방지 (아이디별 잠금과 별도로 IP별)
  if (!hit(`login:${await clientIp()}`, LIMITS.loginPerIp15m, 15 * 60_000).ok) back("/login", "로그인 시도가 너무 많아요. 15분 뒤에 다시 해 주세요.", { id: loginId });
  const wait = throttle.lockedFor(loginId);
  if (wait) back("/login", `여러 번 틀려서 잠시 잠겼어요. ${Math.ceil(wait / 60)}분 뒤에 다시 해 주세요.`, { id: loginId });
  const found = await repo.findLogin(loginId);
  const ok = await verifyPassword(pw, found?.passwordHash);
  if (!found || !ok) {
    throttle.fail(loginId);
    // 아이디가 없는지 비밀번호가 틀렸는지 알려 주지 않는다 (아이디 존재 여부를 숨김)
    back("/login", "아이디 또는 비밀번호가 맞지 않아요.", { id: loginId });
  }
  throttle.success(loginId);
  await startSession(found!.user.id);
  const next = String(formData.get("next") || "/");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  await endSession();
  redirect("/login?bye=1");
}

/** 계정 설정: 닉네임만으로 가입한 예전 계정이 아이디·비밀번호를 처음 정하거나, 비밀번호를 바꾼다 */
export async function credentialsAction(formData: FormData) {
  const user = await requireUser();
  const pw = String(formData.get("password") || "");
  let loginId = user.loginId;
  if (!loginId) {
    const idCheck = auth.validateLoginId(String(formData.get("loginId") || ""));
    if (!idCheck.ok) back("/settings", idCheck.error);
    loginId = (idCheck as { value: string }).value;
  } else {
    const ok = await verifyPassword(String(formData.get("current") || ""), await repo.getPasswordHash(user.id));
    if (!ok) back("/settings", "지금 비밀번호가 맞지 않아요.");
  }
  const pwCheck = auth.validatePassword(pw, loginId);
  if (!pwCheck.ok) back("/settings", (pwCheck as { error: string }).error);
  if (pw !== String(formData.get("password2") || "")) back("/settings", "새 비밀번호 확인이 달라요.");
  try {
    await repo.setCredentials(user.id, { loginId: user.loginId ? undefined : loginId, passwordHash: await hashPassword(pw) });
  } catch (e) {
    if (e instanceof LoginIdTakenError) back("/settings", "이미 쓰고 있는 아이디예요. 다른 아이디를 정해 주세요.");
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(`/settings?saved=${user.loginId ? "pw" : "id"}`);
}

/* ---------------- 권한 관리 (관리자만) ---------------- */

/** 아이디에 관리자·팀 권한 주기. 가입한 아이디만 넣을 수 있다 */
export async function addRoleAction(formData: FormData) {
  const me = await requireRole("admin");
  const back = (q: string) => redirect(`/settings?${q}#roles`);
  const v = auth.validateLoginId(String(formData.get("loginId") || ""));
  const role = formData.get("role") === "admin" ? "admin" : "team";
  if (!v.ok) back(`error=${encodeURIComponent(v.error)}`);
  const id = (v as { value: string }).value;
  if (!(await repo.findLogin(id))) back(`error=${encodeURIComponent(`'${id}'로 가입한 계정이 없어요. 먼저 그 아이디로 가입해야 해요.`)}`);
  const cfg = await loadRoleConfig();
  const list = role === "admin" ? cfg.admins : cfg.team;
  if (!list.includes(id)) list.push(id);
  await saveRoleConfig(cfg, me.loginId ?? me.id);
  revalidatePath("/", "layout");
  back(`saved=role&who=${encodeURIComponent(id)}`);
}

/** 권한 빼기. 서버 설정(환경 변수)에 있는 아이디와 내 아이디는 뺄 수 없다 (잠김 방지) */
export async function removeRoleAction(formData: FormData) {
  const me = await requireRole("admin");
  const back = (q: string) => redirect(`/settings?${q}#roles`);
  const id = String(formData.get("loginId") || "").toLowerCase();
  const role = formData.get("role") === "admin" ? "admin" : "team";
  const env = envRoleLists();
  if ((role === "admin" ? env.admins : env.team).has(id)) back(`error=${encodeURIComponent("서버 설정에 있는 아이디는 여기서 뺄 수 없어요.")}`);
  if (role === "admin" && id === me.loginId?.toLowerCase()) back(`error=${encodeURIComponent("내 관리자 권한은 스스로 뺄 수 없어요. 다른 관리자에게 부탁해 주세요.")}`);
  const cfg = await loadRoleConfig();
  if (role === "admin") cfg.admins = cfg.admins.filter((x) => x !== id);
  else cfg.team = cfg.team.filter((x) => x !== id);
  await saveRoleConfig(cfg, me.loginId ?? me.id);
  revalidatePath("/", "layout");
  back("saved=unrole");
}

export async function nicknameAction(formData: FormData) {
  const user = await requireUser();
  const nickname = String(formData.get("nickname") || "").trim().slice(0, 20);
  if (nickname) await repo.setNickname(user.id, nickname);
  revalidatePath("/", "layout");
  redirect("/settings?saved=nick");
}

/* ---------------- 공고 분석 ---------------- */

function safePlan(deadline: string, name: string, a?: { activities?: string[]; preferred?: string[]; signalKeywords?: string[] }) {
  try {
    // 공고에 블로그 미션이 있으면 블로그를 일정에 섞는다
    const mix = a ? planner.mixForNotice([...(a.activities ?? []), ...(a.preferred ?? []), ...(a.signalKeywords ?? [])].join(" ")) : undefined;
    return planner.planSchedule({ today: todayISO(), deadline, newAccount: true, activityName: name, mix });
  } catch {
    return undefined;
  }
}

export async function analyzeNoticeAction(formData: FormData) {
  const user = await requireUser();
  let text = String(formData.get("text") || "");
  let sourceUrl = String(formData.get("url") || "").trim() || undefined;
  // 새 화면은 입력창이 하나: 주소 한 줄이면 링크로, 아니면 공고 내용으로 본다
  const input = String(formData.get("input") || "").trim();
  if (input) {
    if (/^https?:\/\/\S+$/i.test(input)) sourceUrl = input;
    else {
      text = input;
      const firstUrl = input.match(/https?:\/\/[^\s)]+/i)?.[0];
      if (firstUrl && !sourceUrl) sourceUrl = firstUrl;
    }
  }
  let pageTitle: string | undefined;
  let posters: string[] = [];
  // 링크만 넣었으면 그 페이지를 읽어 온다 (본문을 직접 붙여넣었다면 그걸 우선)
  if (text.trim().length < 20 && sourceUrl) {
    let failure: string | undefined;
    try {
      const page = await fetchNotice(sourceUrl);
      text = page.text;
      pageTitle = page.title;
      sourceUrl = page.finalUrl;
      posters = page.posters;
    } catch (e) {
      failure = e instanceof NoticeFetchError ? e.message : "페이지를 가져오지 못했어요. 본문을 붙여 넣어 주세요";
    }
    if (failure) redirect(`/notice?error=fetch&msg=${encodeURIComponent(failure)}&url=${encodeURIComponent(sourceUrl)}`);
  }
  // 공고 이미지 글자 읽기: 직접 올린 이미지 + 페이지의 포스터 (핵심 정보가 이미지에만 있는 공고가 많다)
  const images: OcrImage[] = [];
  for (const f of formData.getAll("images")) {
    if (!(f instanceof File) || f.size === 0 || f.size > 8 * 1024 * 1024 || images.length >= 4) continue;
    const data = Buffer.from(await f.arrayBuffer());
    const mediaType = imageType(f.name, f.type, data.subarray(0, 16));
    if (mediaType) images.push({ data, mediaType });
  }
  for (const u of posters) {
    if (images.length >= 4) break;
    const img = await fetchImage(u);
    if (img) images.push(img);
  }
  let ocrNote = "";
  let ocrUsage = { inputTokens: 0, outputTokens: 0 };
  if (images.length) {
    const ocr = await readImagesText(images);
    const read = ocr.texts.filter((t) => t.trim().length >= 10).length;
    if (read) text = notice.withImageText(text, ocr.texts);
    if (ocr.tier === "paid") ocrUsage = ocr.usage;
    ocrNote = `ocr=${ocr.engine}&oi=${images.length}&or=${read}`;
  }
  if (text.trim().length < 20) redirect(sourceUrl ? "/notice?error=short" : "/notice?error=empty");
  // 지원서 양식 파일 (선택)
  let form: { name: string; parsed: apply.FormParse } | undefined;
  let formNote = "";
  const file = formData.get("form");
  if (file instanceof File && file.size > 0) {
    try {
      form = { name: file.name, parsed: readFormFile(file.name, Buffer.from(await file.arrayBuffer())) };
    } catch (e) {
      formNote = `formerror=${encodeURIComponent(e instanceof FormReadError ? e.message : "양식 파일을 읽지 못했어요.")}`;
    }
  }
  const hold = await repo.ledger.hold(user.id, "notice_analysis", newId("job")).catch(() => null);
  if (!hold) redirect("/notice?error=credits");
  let actId: string;
  try {
    const year = Number(todayISO().slice(0, 4));
    const r = await notice.analyzeNoticeWithLLM(text, getLLM(), { referenceYear: year, sourceUrl });
    // 이미지 읽기에 쓴 AI 사용량도 함께 정산한다 (예약한 크레딧 안에서)
    await repo.ledger.settle(hold, { inputTokens: r.usage.inputTokens + ocrUsage.inputTokens, outputTokens: r.usage.outputTokens + ocrUsage.outputTokens }, r.tier === "paid" || ocrUsage.inputTokens > 0 ? "paid" : r.tier);
    // 페이지 제목이 활동 이름처럼 보이면 그걸 먼저 (본문 첫 줄은 '자세한 내용은 포스터를…' 같은 안내문일 때가 많다)
    const pt = cleanTitle(pageTitle);
    const looksLikeName = (t?: string) => !!t && /모집|서포터즈|기자단|대외활동|공모|앰버서더|홍보단|크리에이터|인턴/.test(t);
    const name = String(formData.get("name") || "").trim() || (looksLikeName(pt) ? pt : undefined) || (looksLikeName(r.analysis.title) ? r.analysis.title : undefined) || pt || r.analysis.title || "새 활동";
    const act: Activity = {
      id: newId("act"),
      userId: user.id,
      name,
      sourceUrl,
      analysis: r.analysis, // 공고 원문은 저장하지 않는다
      guides: notice.toActionGuides(r.analysis),
      createdAt: new Date().toISOString(),
    };
    if (r.analysis.deadline) act.plan = safePlan(r.analysis.deadline, name, r.analysis);
    // 지원서 양식 파일을 같이 올렸으면 문항을 읽어 지원서에 합친다 (파일은 저장하지 않는다)
    if (form) {
      act.application = apply.startApplication({ activityName: name, notice: r.analysis });
      const imp = apply.importForm(act.application, form.parsed, form.name);
      formNote = `form=ok&fq=${form.parsed.questions.length}&ff=${form.parsed.fields.length}&fa=${imp.added}`;
    }
    await repo.saveActivity(act);
    actId = act.id;
  } catch (e) {
    await repo.ledger.release(hold);
    throw e;
  }
  (await cookies()).set(ACT_COOKIE, actId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  const notes = [formNote, ocrNote].filter(Boolean).join("&");
  redirect(notes ? `/notice/result?${notes}` : "/notice/result");
}

/** "달콤제과 서포터즈 13기 모집 | 링커리어" → "달콤제과 서포터즈 13기 모집" */
function cleanTitle(t?: string): string | undefined {
  const v = t?.split(/\s[|\-–:]\s/)[0]?.trim();
  return v ? v.slice(0, 60) : undefined;
}

/** 사이드바에서 활동 고르기 */
export async function selectActivityAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("activityId") || "");
  const next = String(formData.get("next") || "/");
  const list = await repo.listActivities(user.id);
  if (list.some((a) => a.id === id)) (await cookies()).set(ACT_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function setDeadlineAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const deadline = String(formData.get("deadline") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) redirect("/calendar");
  act.analysis.deadline = deadline;
  const old = act.plan;
  act.plan = safePlan(deadline, act.name, act.analysis);
  // 다시 계산해도 같은 날·같은 포맷 콘텐츠의 AI 주제·내 아이디어·캡션은 그대로 둔다
  if (old && act.plan) {
    for (const it of act.plan.items) {
      const prev = old.items.find((o) => o.kind === "content" && it.kind === "content" && o.date === it.date && o.format === it.format);
      if (!prev) continue;
      if (prev.aiTopic) Object.assign(it, { title: prev.title, purpose: prev.purpose, aiTopic: true });
      if (prev.idea) it.idea = prev.idea;
      if (prev.caption) it.caption = prev.caption;
      if (prev.product) it.product = prev.product;
    }
  }
  await repo.saveActivity(act);
  revalidatePath("/", "layout");
  redirect(act.plan ? "/calendar" : "/calendar?error=deadline");
}

/* ---------------- 지원서 뼈대 ---------------- */

function parseExperiences(raw: string): skeleton.Experience[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [title = "", description = "", metrics = ""] = l.split("|").map((x) => x.trim());
      return { title, description, metrics: metrics ? metrics.split(",").map((m) => m.trim()).filter(Boolean) : undefined };
    });
}

export async function skeletonAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const profile: skeleton.ApplicantProfile = {
    experiences: parseExperiences(String(formData.get("experiences") || "")),
    channels: formData.get("hasChannel") ? [{ platform: "instagram" }] : [],
  };
  const extraQ = String(formData.get("questions") || "").split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
  const base = skeleton.buildSkeleton({ questions: extraQ, notice: act.analysis, profile });
  const hold = await repo.ledger.hold(user.id, "skeleton", newId("job")).catch(() => null);
  if (!hold) {
    act.skeleton = base; // 크레딧이 없으면 규칙 기반 뼈대만
  } else {
    try {
      const r = await skeleton.refineSkeletonWithLLM(base, profile, getLLM());
      await repo.ledger.settle(hold, r.usage, r.tier);
      act.skeleton = r.skeleton;
    } catch {
      await repo.ledger.release(hold);
      act.skeleton = base;
    }
  }
  await repo.saveActivity(act);
  revalidatePath("/", "layout");
  redirect("/skeleton");
}

/* ---------------- 계정 관리 (이미 있는 계정) ---------------- */


/** "@supportlab.tech", "instagram.com/supportlab.tech/" 무엇을 넣어도 아이디만 남긴다 */
function handleOf(raw: string): string {
  const s = raw.trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?#\s]/)[0] ?? "";
  return s.toLowerCase();
}

/** 지금 프로필(아이디·이름·소개글·링크)을 저장한다. 인스타 프로필은 API로 바꿀 수 없어서 사용자가 앱에서 직접 고친다 */
export async function saveProfileAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const handle = handleOf(String(formData.get("username") || ""));
  if (handle && account.validateUsername(handle).length) redirect(`/account?fix=profile&acct=${encodeURIComponent(`아이디: ${account.validateUsername(handle)[0]!}`)}#improve`);
  const website = String(formData.get("website") || "").trim().slice(0, 300);
  if (website && !/^https?:\/\//i.test(website) && !/^[\w-]+(\.[\w-]+)+/.test(website)) redirect(`/account?fix=profile&acct=${encodeURIComponent("링크 주소를 확인해 주세요")}#improve`);
  const profile: account.AccountProfile = {
    ...(act.accountKit?.profile ?? {}),
    username: handle || undefined,
    name: String(formData.get("name") || "").trim().slice(0, 30) || undefined,
    bio: String(formData.get("bio") || "").replace(/\r/g, "").slice(0, 300) || undefined,
    website: website || undefined,
    interest: String(formData.get("interest") || "").trim().slice(0, 20) || undefined,
    source: user.ig ? "instagram" : "manual",
    at: todayISO(),
  };
  act.accountKit = { ...(act.accountKit ?? {}), profile };
  await repo.saveActivity(act);
  if (!user.ig && handle !== (user.igHandle ?? "")) await repo.setIgHandle(user.id, handle || null);
  revalidatePath("/account");
  redirect("/account?acct=saved&fix=profile#improve");
}

/**
 * 인스타 프로필 초안 저장 (공식 연결된 계정).
 * 인스타 API는 소개글 · 이름 · 링크를 바꾸는 기능을 주지 않아서, 초안을 저장해 두고 사용자가 인스타에서 붙여넣는다.
 */
export async function saveDraftAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const website = String(formData.get("website") || "").trim().slice(0, 300);
  const draft: account.ProfileDraft = {
    name: String(formData.get("name") || "").trim().slice(0, 30) || undefined,
    bio: String(formData.get("bio") || "").replace(/\r/g, "").slice(0, account.BIO_MAX) || undefined,
    website: website || undefined,
    at: new Date().toISOString(),
  };
  const interest = String(formData.get("interest") || "").trim().slice(0, 20) || undefined;
  const prev = act.accountKit?.profile;
  act.accountKit = { ...(act.accountKit ?? {}), draft, profile: { ...(prev ?? { source: "instagram", at: todayISO() }), interest } };
  await repo.saveActivity(act);
  revalidatePath("/account");
  redirect("/account?acct=drafted&fix=profile#now");
}

/** 실험실 결과(소개글 · 이름 칸)를 인스타 프로필 초안에 넣는다. 다른 칸은 지금 초안(없으면 인스타 지금 값)을 그대로 둔다 */
export async function labToDraftAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const field = String(formData.get("field") || "");
  const value = String(formData.get("value") || "").replace(/\r/g, "");
  if (field !== "bio" && field !== "name") redirect("/account?fix=profile#improve");
  const base = act.accountKit?.draft ?? { at: "" };
  const draft: account.ProfileDraft = { ...base, [field]: field === "bio" ? value.slice(0, account.BIO_MAX) : value.slice(0, 30), at: new Date().toISOString() };
  act.accountKit = { ...(act.accountKit ?? {}), draft };
  await repo.saveActivity(act);
  revalidatePath("/account");
  redirect("/account?acct=drafted&fix=profile#now");
}

/** 인스타 아이디만으로 연결 (공식 로그인 없이) */
export async function connectInstaHandleAction(formData: FormData) {
  const user = await requireUser();
  const handle = handleOf(String(formData.get("username") || ""));
  const err = handle ? account.validateUsername(handle)[0] : "인스타 아이디를 적어 주세요";
  if (err) redirect(`/account?acct=${encodeURIComponent(`아이디: ${err}`)}`);
  await repo.setIgHandle(user.id, handle);
  revalidatePath("/", "layout");
  redirect("/account?acct=connected");
}

/** 아이디로 연결한 인스타를 뺀다 (공식 연결이 있으면 그것도 끊는다) */
export async function removeInstaAction() {
  const user = await requireUser();
  if (user.ig) await repo.clearUserIg(user.id);
  await repo.setIgHandle(user.id, null);
  revalidatePath("/", "layout");
  redirect("/account?acct=removed");
}

/** 블로그 연결 상태를 내 모든 서포터즈에 똑같이 저장한다 (같은 블로그를 쓰니까) */
async function setBlogAll(userId: string, blog: { id: string; at: string } | undefined) {
  for (const a of await repo.listActivities(userId)) {
    a.accountKit = { ...(a.accountKit ?? {}), blog };
    await repo.saveActivity(a);
  }
}

/** 네이버 블로그 연결: 공식 API가 없어 공개 RSS(글 제목·날짜·주소)만 읽는다 */
export async function connectBlogAction(formData: FormData) {
  const user = await requireUser();
  const id = account.blogIdOf(String(formData.get("blog") || ""));
  if (!id) redirect(`/account?acct=${encodeURIComponent("블로그 주소나 아이디를 확인해 주세요 (예: blog.naver.com/아이디)")}`);
  await setBlogAll(user.id, { id, at: todayISO() });
  revalidatePath("/account");
  redirect("/account?acct=blog");
}

export async function removeBlogAction() {
  const user = await requireUser();
  await setBlogAll(user.id, undefined);
  revalidatePath("/account");
  redirect("/account?acct=blogremoved");
}

/** 공식 연결을 끊는다. 아이디와 옮겨 적은 프로필은 남긴다 */
export async function disconnectIgAction() {
  const user = await requireUser();
  await repo.clearUserIg(user.id);
  revalidatePath("/", "layout");
  redirect("/account?acct=disconnected");
}

/* ---------------- 캘린더 · 피드백 반영 ---------------- */

export async function applySuggestionAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const itemId = String(formData.get("itemId") || "");
  const to = String(formData.get("to") || "") as "reels" | "cardnews" | "post" | "blog";
  if (act.plan && itemId && ["reels", "cardnews", "post", "blog"].includes(to)) {
    act.plan = planner.changeFormat(act.plan, itemId, to);
    await repo.saveActivity(act);
  }
  revalidatePath("/", "layout");
  if (formData.get("back") === "studio") redirect(`/studio?item=${encodeURIComponent(itemId)}`);
  redirect(itemId ? `/calendar?day=${act.plan?.items.find((i) => i.id === itemId)?.date ?? ""}` : "/calendar");
}

/* ---------------- 콘텐츠 제작 ---------------- */

/**
 * AI 작업 하나를 크레딧과 함께 돌린다.
 * - AI가 연결되지 않았거나(데모 모드) 크레딧이 모자라면 규칙 기반 결과를 준다 (크레딧 0)
 * - AI가 실제로 만든 결과(source=ai)일 때만 크레딧을 정산하고, 규칙으로 대신했으면 잡아 둔 크레딧을 돌려준다
 */

function hashtagsFor(act: Activity): string[] {
  return ["서포터즈", act.name.split(" ")[0] ?? "", "대학생"].filter(Boolean);
}

const studioUrl = (id: string, q: Record<string, string | undefined> = {}) => {
  const p = new URLSearchParams({ item: id });
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  return `/studio?${p.toString()}`;
};

export async function planScenesAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  const style = String(formData.get("style") || "review") as "review" | "challenge" | "routine";
  const targetSec = Number(formData.get("targetSec") || 15) as 15 | 20 | 30;
  const product = String(formData.get("product") || "").trim().slice(0, 40);
  const idea = String(formData.get("idea") || "").trim().slice(0, 600);
  const act = await activityOrRedirect(user.id);
  const item = act.plan?.items.find((i) => i.id === planItemId);
  if (!item) redirect("/studio");
  const brief = briefFor(act, item!, product, idea);
  const r = await withCredits(user.id, "reels_plan", (llm) => content.planScenesAI(llm, brief, { targetSec, style }), () => content.planScenes({ title: item!.title, product: brief.product, targetSec, style }));
  await repo.setScenes(user.id, planItemId, r.value);
  if (idea !== (item!.idea ?? "") || product !== (item!.product ?? "")) {
    item!.idea = idea || undefined;
    item!.product = product || undefined;
    await repo.saveActivity(act);
  }
  redirect(studioUrl(planItemId, { made: r.source, note: r.note }));
}

/** 캡션 코치: 내 경험으로만 캡션을 쓴다. 경험이 모자라면 질문을 돌려준다 */
export async function captionAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  const experience = String(formData.get("experience") || "").trim().slice(0, 800);
  const act = await activityOrRedirect(user.id);
  const item = act.plan?.items.find((i) => i.id === planItemId);
  if (!item) redirect("/studio");
  const scenes = (await repo.getScenes(user.id, planItemId)) ?? [];
  const brief = briefFor(act, item!, item!.product ?? "", experience);
  const tags = hashtagsFor(act);
  const ask = [...experience].length < 6;
  const r = ask
    ? await content.captionAI(getLLM(), brief, scenes, "", tags) // 모델을 부르지 않고 질문만 돌려준다
    : await withCredits(user.id, "content_draft", (llm) => content.captionAI(llm, brief, scenes, experience, tags), () => ({ caption: "", question: "" }));
  // 크레딧·AI가 없어 규칙으로 대신했으면 경험을 그대로 넣은 기본 캡션
  const caption = r.value.caption || content.draftCaption({ title: item!.title, product: brief.product }, scenes, tags).replace("[여기에 내 경험 한 줄을 직접 써 주세요]", experience);
  item!.idea = experience || item!.idea;
  item!.caption = caption;
  await repo.saveActivity(act);
  redirect(studioUrl(planItemId, { cap: r.source, ask: r.value.question || undefined, note: r.note }) + "#caption");
}

export async function saveCaptionAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  const act = await activityOrRedirect(user.id);
  const item = act.plan?.items.find((i) => i.id === planItemId);
  if (item) {
    item.caption = String(formData.get("caption") || "").slice(0, 2200);
    await repo.saveActivity(act);
  }
  redirect(studioUrl(planItemId, { saved: "1" }) + "#caption");
}

/** 캘린더의 남은 콘텐츠 주제를 이 활동 공고에 맞춰 AI로 다시 짠다 */
export async function topicsAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  if (!act.plan) redirect("/calendar");
  const interests = String(formData.get("interests") || "").trim().slice(0, 200);
  const slots = act.plan!.items
    .filter((i) => i.kind === "content" && i.status !== "past" && i.format && i.format !== "check")
    .map((i) => ({ id: i.id, date: i.date, format: i.format as content.MakeFormat, title: i.title }));
  const ctx = { activityName: act.name, interests, notice: { activities: act.analysis.activities ?? [], preferred: act.analysis.preferred ?? [], signalKeywords: act.analysis.signalKeywords ?? [] } };
  const r = await withCredits(user.id, "calendar_topics", (llm) => content.suggestTopicsAI(llm, ctx, slots), () => ({}) as Record<string, content.Topic>);
  let n = 0;
  for (const it of act.plan!.items) {
    const t = r.value[it.id];
    if (!t) continue;
    it.title = t.title;
    it.purpose = t.purpose;
    it.aiTopic = true;
    n++;
  }
  if (n) await repo.saveActivity(act);
  revalidatePath("/", "layout");
  const q = new URLSearchParams({ topics: String(n) });
  if (r.note) q.set("note", r.note);
  redirect(`/calendar?${q.toString()}`);
}

export async function uploadClipsAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  await mkdir(WORK_DIR, { recursive: true });
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("scene_") || !(value instanceof File) || value.size === 0) continue;
    const sceneIndex = Number(key.slice(6));
    const ext = (value.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
    const id = newId("clip");
    const storageKey = `clips/${user.id}/${planItemId}/${sceneIndex}_${id}.${ext}`;
    const buf = Buffer.from(await value.arrayBuffer());
    // 길이·오디오 확인은 로컬 임시 파일로
    const tmp = join(WORK_DIR, `${id}.${ext}`);
    await writeFile(tmp, buf);
    const info = await probeWithFfmpeg(tmp, ffmpegPath());
    await files.put(storageKey, buf, value.type || "video/mp4");
    await repo.putClip({ id, userId: user.id, planItemId, sceneIndex, storageKey, durationSec: info.durationSec, hasAudio: info.hasAudio });
  }
  redirect(`/studio?item=${planItemId}`);
}

export async function renderAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  const scenes = (await repo.getScenes(user.id, planItemId)) ?? [];
  const clips = await repo.listClips(user.id, planItemId);
  // ffmpeg는 로컬 파일이 필요하므로 저장소에서 내려받아 경로로 바꾼다
  const local = await Promise.all(
    clips.map(async (c) => {
      const path = await files.toLocal(c.storageKey);
      // 장면에 맞는 구간을 고르려고 클립을 잰다. 실패해도 가운데 구간으로 편집은 계속한다
      const features = await analyzeClipFeatures(path, c, ffmpegPath()).catch((e) => {
        console.error("[render] 구간 분석 실패", e);
        return undefined;
      });
      return { id: c.id, path, durationSec: c.durationSec, hasAudio: c.hasAudio, sceneIndex: c.sceneIndex, features };
    }),
  );
  const m = content.matchClips(scenes, local);
  const font = captionFont();
  if (!font) redirect(`/studio?item=${planItemId}&error=font`);
  // 편집 연출: 저장해 둔 것(AI가 정했거나 사람이 고친 것) → 없으면 트렌드 형식에 맞춘 기본 연출
  const act = await currentActivity(user.id);
  const item = act?.plan?.items.find((i) => i.id === planItemId);
  const dScenes = scenes.map((s) => ({ role: s.role, onScreenText: s.onScreenText, durationSec: s.durationSec }));
  const direction = formData.get("direction") === "off" ? undefined : item?.direction?.scenes.length === scenes.length ? item.direction : content.fallbackDirection(dScenes, item?.shoot?.format, item?.product ?? "", item?.shoot?.analysis?.palette?.[0]);
  const plan = content.buildEditPlan(m.matches, { captions: formData.get("captions") !== "off", direction });
  if (plan.segments.length === 0) redirect(`/studio?item=${planItemId}&error=noclips`);
  const id = newId("r");
  const out = join(WORK_DIR, `${id}.mp4`);
  await mkdir(WORK_DIR, { recursive: true });
  // 기본은 CPU(libx264). FFMPEG_ENCODER로 다른 인코더를 줄 수 있고, 실패하면 CPU로 다시 시도
  const encoder = process.env.FFMPEG_ENCODER || "libx264";
  try {
    await renderWithFfmpeg(plan, { outPath: out, fontFile: font!, workDir: join(WORK_DIR, id), ffmpegPath: ffmpegPath(), encoder }).catch(async (e) => {
      if (encoder === "libx264") throw e;
      console.error("[render] GPU 인코더 실패, CPU로 다시", e);
      await renderWithFfmpeg(plan, { outPath: out, fontFile: font!, workDir: join(WORK_DIR, id), ffmpegPath: ffmpegPath(), encoder: "libx264" });
    });
  } catch (e) {
    console.error("[render]", e);
    redirect(`/studio?item=${planItemId}&error=render`);
  }
  const storageKey = `renders/${user.id}/${id}.mp4`;
  await files.put(storageKey, await readFile(out), "video/mp4");
  await repo.addRender({ id, userId: user.id, planItemId, storageKey, totalSec: plan.totalSec, createdAt: new Date().toISOString() });
  redirect(`/studio?item=${planItemId}`);
}

/* ---------------- 예약 게시 ---------------- */

/** 폼의 '첫 댓글 자동 달기' 칸 → 예약에 붙일 댓글 */
function firstCommentOf(formData: FormData): publish.FirstComment | undefined {
  const text = String(formData.get("firstComment") || "").trim().slice(0, publish.COMMENT_MAX);
  if (!text) return undefined;
  const d = Number(formData.get("commentDelay"));
  const delayMin = (publish.COMMENT_DELAYS as readonly number[]).includes(d) ? d : 0;
  return { text, delayMin, status: "pending" };
}

export async function scheduleAction(formData: FormData) {
  const user = await requireUser();
  const renderId = String(formData.get("renderId") || "");
  const r = await repo.getRender(renderId);
  if (!r || r.userId !== user.id) redirect("/studio");
  // 인스타 서버가 가져갈 공개 https 주소: /api/media 가 저장소 파일을 넘겨준다
  const mediaUrl = `${await publicBase()}/api/media/${r.id}?s=${signKey(`render:${r.id}`)}`;
  const local = String(formData.get("publishAt") || "");
  const publishAt = new Date(`${local}:00+09:00`).toISOString();
  let post: publish.ScheduledPost | undefined;
  let error: string | undefined;
  try {
    post = publish.schedulePost(
      { id: newId("post"), userId: user.id, igUserId: user.ig?.userId ?? "demo", planItemId: r.planItemId, mediaType: "REELS", mediaUrl, caption: String(formData.get("caption") || ""), publishAt, firstComment: firstCommentOf(formData) },
      new Date(),
    );
  } catch (e) {
    error = (e as Error).message;
  }
  if (error || !post) redirect(`/studio?item=${r.planItemId}&error=${encodeURIComponent(error ?? "예약 실패")}`);
  await repo.savePosts([post]);
  redirect(`/studio?item=${r.planItemId}`);
}

/** 카드뉴스·게시물 예약: 카드뉴스는 만든 장들을 순서대로 캐러셀로, 게시물은 만든 한 장을 이미지로 */
export async function scheduleFeedAction(formData: FormData) {
  const user = await requireUser();
  const act = await activityOrRedirect(user.id);
  const planItemId = String(formData.get("planItemId") || "");
  const item = act.plan?.items.find((i) => i.id === planItemId);
  if (!item) redirect("/studio");
  // 카드뉴스는 만든 장 이미지들, 게시물은 문구까지 얹어 만든 한 장
  const keys = (item.format === "cardnews" ? item.card?.imageKeys : item.photo?.mode === "carousel" ? item.photo.imageKeys : item.photo?.imageKey ? [item.photo.imageKey] : []) ?? [];
  const back = (q: string) => redirect(`/studio?item=${encodeURIComponent(planItemId)}&${q}#posts`);
  if (!keys.length) back(`error=${encodeURIComponent(item.format === "cardnews" ? "카드 이미지를 먼저 만들어 주세요" : "게시 이미지를 먼저 만들어 주세요")}`);
  const base = await publicBase();
  const urls = keys.slice(0, publish.CAROUSEL_LIMIT).map((k) => `${base}${imgPath(k)}`);
  const caption = String(formData.get("caption") || "");
  const local = String(formData.get("publishAt") || "");
  const publishAt = new Date(`${local}:00+09:00`).toISOString();
  let post: publish.ScheduledPost | undefined;
  let error: string | undefined;
  try {
    post = publish.schedulePost(
      { id: newId("post"), userId: user.id, igUserId: user.ig?.userId ?? "demo", planItemId, mediaType: urls.length > 1 ? "CAROUSEL" : "IMAGE", mediaUrl: urls[0]!, ...(urls.length > 1 ? { mediaUrls: urls } : {}), caption, publishAt, firstComment: firstCommentOf(formData) },
      new Date(),
    );
  } catch (e) {
    error = (e as Error).message;
  }
  if (error || !post) back(`error=${encodeURIComponent(error ?? "예약 실패")}`);
  await repo.savePosts([post!]);
  item.caption = caption || item.caption;
  await repo.saveActivity(act);
  back("scheduled=1");
}

/* ---------------- 추적 링크 ---------------- */

export async function createTrackLinkAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "").slice(0, 40);
  const back = (q: string) => redirect(`/studio?item=${encodeURIComponent(planItemId)}&${q}#links`);
  if (!hit(`link:${user.id}`, 20, 3600_000).ok) back(`error=${encodeURIComponent("링크를 너무 많이 만들었어요. 잠시 뒤에 해 주세요.")}`);
  const host = (await publicBase()).replace(/^https?:\/\//, "");
  const t = checkTarget(String(formData.get("target") || ""), host);
  if (!t.ok) back(`error=${encodeURIComponent(t.error)}`);
  const placement = formData.get("placement") === "story" ? "story" : formData.get("placement") === "other" ? "other" : "bio";
  await repo.createTrackLink({ code: makeCode(), userId: user.id, planItemId: planItemId || undefined, target: (t as { url: string }).url, label: String(formData.get("label") || "").trim().slice(0, 40) || undefined, placement, createdAt: new Date().toISOString() });
  back("saved=link");
}

export async function deleteTrackLinkAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "").slice(0, 40);
  await repo.deleteTrackLink(user.id, String(formData.get("code") || ""));
  redirect(`/studio?item=${encodeURIComponent(planItemId)}#links`);
}

export async function cancelPostAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("postId") || "");
  const p = (await repo.listPosts(user.id)).find((x) => x.id === id);
  if (p && p.status !== "published") await repo.savePosts([publish.cancelPost(p, new Date())]);
  revalidatePath("/studio");
}

/** 지금 상태 확인: 주기 작업을 지금 한 번 실행하고, 무엇이 바뀌었는지 화면에 알려 준다. (배포에서는 /api/cron/publish 도 주기적으로 실행된다) */
export async function runTickNowAction(formData: FormData) {
  const user = await requireUser();
  const planItemId = String(formData.get("planItemId") || "");
  const base = await publicBase();
  const before = (await repo.listPosts(user.id)).filter((p) => !["published", "failed", "canceled"].includes(p.status)).map((p) => fixDemoUrls(p, base));
  let mine = before;
  const { client, tokenFor, demo } = publisherFor(user);
  if (demo) {
    // 데모: 예약 시각까지 기다리지 않고 컨테이너 생성 → 처리 → 게시 단계를 바로 진행해 보여준다
    const latest = Math.max(Date.now(), ...mine.map((p) => new Date(p.publishAt).getTime()));
    const wait = Math.max(0, ...mine.map((p) => p.firstComment?.delayMin ?? 0));
    const demoNow = new Date(latest + (wait + 1) * 60_000);
    for (let i = 0; i < 4; i++) mine = await publish.tick(mine, demoNow, client, tokenFor);
  } else {
    mine = await publish.tick(mine, new Date(), client, tokenFor);
  }
  await repo.savePosts(mine);
  const prev = new Map(before.map((p) => [p.id, p.status]));
  const changed = mine.filter((p) => prev.get(p.id) !== p.status);
  const label: Record<string, string> = { container_created: "인스타가 영상을 처리하기 시작했어요", ready: "게시 대기로 바뀌었어요", commenting: "게시됐어요 · 첫 댓글 대기 중", published: "게시됐어요", failed: "실패했어요", scheduled: "다시 예약 상태예요" };
  let msg: string;
  if (!before.length) msg = "확인할 예약이 없어요.";
  else if (changed.length) msg = changed.map((p) => label[p.status] ?? p.status).join(" · ");
  else {
    const next = Math.min(...mine.map((p) => new Date(p.publishAt).getTime()));
    const at = new Date(next).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
    msg = next > Date.now() ? `바뀐 것 없음 · 아직 예약 시각(${at}) 전이에요. 시각이 되면 자동으로 올라가요.` : "바뀐 것 없음 · 인스타가 아직 처리 중이에요. 몇 분 뒤 다시 확인해 주세요.";
  }
  const time = new Date().toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  revalidatePath("/studio");
  redirect(`/studio?${planItemId ? `item=${encodeURIComponent(planItemId)}&` : ""}tick=${encodeURIComponent(`${time} 확인 · ${msg}`)}#posts`);
}

/* ---------------- 합격자 기여 ---------------- */

export async function contributeAction(formData: FormData) {
  const user = await requireUser();
  const activityName = String(formData.get("activityName") || "").trim();
  if (!activityName) redirect("/contribute?error=" + encodeURIComponent("활동 이름을 입력해 주세요"));
  const activityKey = activityName.replace(/\s+/g, "-").toLowerCase();
  let c = contribution.newContribution(newId("c"), user.id, activityKey, activityName);
  const result = String(formData.get("result") || "") as contribution.ApplicationResult;
  const story = String(formData.get("story") || "").trim().slice(0, 5000);
  const field = String(formData.get("field") || "").trim();
  const proof = formData.get("proof");
  let proofRef: string | undefined;
  if (proof instanceof File && proof.size > 0) {
    proofRef = `proofs/${user.id}/${c.id}_${proof.name.replace(/[^\w.]/g, "_")}`;
    await files.put(proofRef, Buffer.from(await proof.arrayBuffer()), proof.type || "image/png");
  }
  const structure = String(formData.get("structure") || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [question = "", emphasis = ""] = l.split("|").map((x) => x.trim());
      return { question, emphasis: emphasis.split(",").map((e) => e.trim()).filter(Boolean) };
    });
  c = {
    ...c,
    result: result || undefined,
    igAccountId: user.ig?.userId,
    selectedMediaIds: user.ig ? formData.getAll("media").map(String) : [],
    story: story || undefined,
    field: field || undefined,
    proofUploadRef: proofRef,
    proofRedacted: formData.get("redacted") === "on",
    structure: formData.get("shareStructure") === "on" && structure.length ? structure : undefined,
  };
  const agreed = Object.fromEntries(contribution.REQUIRED_CONSENTS.map((k) => [k, formData.get(`consent_${k}`) === "on"]));
  c = contribution.recordConsents(c, agreed, new Date().toISOString());
  let error: string | undefined;
  try {
    c = await contribution.submit(c, repo.ledger, new Date().toISOString());
  } catch (e) {
    error = (e as Error).message;
  }
  if (error) {
    if (proofRef) await files.remove(proofRef);
    redirect("/contribute?error=" + encodeURIComponent(error));
  }
  if (c.story) c = { ...c, storyReviewId: await codeStory(c, user.id) };
  await repo.saveContribution(c);
  revalidatePath("/", "layout");
  redirect("/contribute?done=1");
}

const RESULT_LABEL: Record<contribution.ApplicationResult, string> = { final_pass: "최종 합격", document_pass: "서류 합격", fail: "불합격" };

/**
 * 사용자가 쓴 합격 후기를 코드북으로 코딩해 검수 대기에 넣는다.
 * 관리자가 승인하기 전(pendingApproval)에는 합격 경향에 들어가지 않는다.
 * AI가 실패해도 규칙 기반 초안으로 저장한다 (팀이 /reviews에서 점수를 다시 본다).
 */
async function codeStory(c: contribution.Contribution, userId: string): Promise<string> {
  const meta: trends.ReviewMeta = {
    url: `supportlab://contribution/${c.id}`,
    sourceName: "서포트랩 사용자 공유",
    title: c.activityName,
    activity: c.activityName,
    field: c.field,
  };
  let coded: trends.CodingResult;
  try {
    coded = await trends.codeReviewWithLLM(c.story!, meta, getLLM());
  } catch (e) {
    console.error("[contribute] 후기 코딩 실패", e);
    coded = trends.codeReviewByRules(c.story!);
  }
  const now = new Date().toISOString();
  const r: trends.CodedReview = {
    id: newId("rv"),
    meta,
    ai: { ...coded, codedAt: now },
    codebook: trends.CODEBOOK_VERSION,
    status: "AI 초안",
    createdBy: userId,
    createdAt: now,
    contributionId: c.id,
    pendingApproval: true,
  };
  await repo.saveCodedReview(r);
  // 공유 글은 바로 자동 검수한다 (응답을 보낸 뒤 돌아서 사용자를 기다리게 하지 않는다)
  after(() => autoReview(r.id, c.story).then(() => undefined, (e) => console.error("[auto] 공유 후기 자동 검수 실패", e)));
  return r.id;
}

export async function withdrawAction(formData: FormData) {
  const user = await requireUser();
  const c = await repo.getContribution(String(formData.get("id") || ""));
  if (c && c.userId === user.id && c.status !== "withdrawn") {
    if (c.proofUploadRef) await files.remove(c.proofUploadRef);
    if (c.storyReviewId) await repo.deleteCodedReview(c.storyReviewId);
    await repo.saveContribution({ ...(await contribution.withdraw(c, repo.ledger, new Date().toISOString())), storyReviewId: undefined });
  }
  revalidatePath("/", "layout");
  redirect("/contribute");
}

async function review(formData: FormData, decision: "approve" | "reject") {
  const reviewer = await requireRole("admin");
  let c = await repo.getContribution(String(formData.get("id") || ""));
  if (!c) redirect("/reviews#shared");
  // 자기 공유는 자기가 검수하지 않는다 (크레딧을 스스로 주지 못하게)
  if (c.userId === reviewer.id) redirect("/reviews?shareError=" + encodeURIComponent("내가 올린 공유는 다른 관리자가 승인해야 해요.") + "#shared");
  const at = new Date().toISOString();
  if (c.status === "submitted") c = contribution.startReview(c, reviewer.id, at);
  const checks = Object.fromEntries(Object.keys(contribution.REVIEW_CHECKS).map((k) => [k, formData.get(`chk_${k}`) === "on"]));
  const proofRef = c.proofUploadRef;
  let error: string | undefined;
  try {
    c = await contribution.decide(c, { reviewerId: reviewer.id, checks, decision, reason: String(formData.get("reason") || "") || undefined }, repo.ledger, at);
  } catch (e) {
    error = (e as Error).message;
  }
  await repo.saveContribution(c);
  if (error) redirect("/reviews?shareError=" + encodeURIComponent(error) + "#shared");
  if (proofRef) await files.remove(proofRef); // 검수가 끝나면 증빙 이미지는 삭제
  // 후기 코딩 결과: 승인하면 경향에 넣고(증빙을 확인했으면 결과도 확정), 반려하면 지운다
  if (c.storyReviewId) {
    const rv = await repo.getCodedReview(c.storyReviewId);
    if (rv && decision === "approve") {
      rv.pendingApproval = false;
      rv.meta.result = c.result === "fail" ? "불합격" : checks.proof_shows_result && c.result ? RESULT_LABEL[c.result] : "확인 필요";
      await repo.saveCodedReview(rv);
    } else if (rv) {
      await repo.deleteCodedReview(rv.id);
      await repo.saveContribution({ ...c, storyReviewId: undefined });
    }
    revalidatePath("/trends");
    revalidatePath("/reviews");
  }
  revalidatePath("/", "layout");
  redirect("/reviews#shared");
}

/** 승인·반려 버튼을 각각의 액션으로 연결 (폼 제출 버튼 값은 서버 액션에 전달되지 않는다) */
export async function approveReviewAction(formData: FormData) {
  return review(formData, "approve");
}
export async function rejectReviewAction(formData: FormData) {
  return review(formData, "reject");
}

/* ---------------- 브라우저 → Storage 직접 업로드 (배포 환경) ---------------- */

/** 업로드할 클립의 서명 업로드 주소를 만든다. 영상은 서버를 거치지 않고 Storage로 바로 올라간다. */
export async function signClipUploadAction(planItemId: string, sceneIndex: number, fileName: string) {
  const user = await requireUser();
  const ext = (fileName.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
  const storageKey = `clips/${user.id}/${planItemId}/${sceneIndex}_${newId("clip")}.${ext}`;
  const signedUrl = await files.createUploadUrl(storageKey);
  if (!signedUrl) throw new Error("직접 업로드는 Supabase 모드에서만 쓸 수 있어요");
  return { storageKey, signedUrl };
}

/** 촬영 모드(로컬 개발, 저장소 직접 업로드가 없을 때): 찍은 장면 영상을 서버로 받아 저장한다 */
export async function uploadClipDirectAction(fd: FormData) {
  const user = await requireUser();
  const planItemId = String(fd.get("planItemId") ?? "").replace(/[^\w-]/g, "");
  const sceneIndex = Number(fd.get("sceneIndex"));
  const f = fd.get("video");
  if (!planItemId || !Number.isFinite(sceneIndex) || !(f instanceof File) || f.size === 0) throw new Error("영상을 받지 못했어요");
  if (f.size > 200 * 1024 * 1024) throw new Error("영상이 너무 커요 (200MB까지)");
  const ext = f.type.includes("mp4") ? "mp4" : "webm";
  const storageKey = `clips/${user.id}/${planItemId}/${sceneIndex}_${newId("clip")}.${ext}`;
  await files.put(storageKey, Buffer.from(await f.arrayBuffer()), f.type || "video/webm");
  await registerClipAction(planItemId, sceneIndex, storageKey);
}

/** 참고 릴스 화면 녹화를 저장소로 바로 올릴 주소 (분석이 끝나면 지운다). 로컬 개발이면 null */
export async function signRefUploadAction(planItemId: string, fileName: string) {
  const user = await requireUser();
  const ext = (fileName.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
  const storageKey = `refs/${user.id}/${planItemId.replace(/[^\w-]/g, "")}/${newId("ref")}.${ext}`;
  const signedUrl = await files.createUploadUrl(storageKey);
  return signedUrl ? { storageKey, signedUrl } : null;
}

/** 업로드가 끝난 클립을 등록한다 (길이·오디오는 서버가 내려받아 확인). */
export async function registerClipAction(planItemId: string, sceneIndex: number, storageKey: string) {
  const user = await requireUser();
  if (!storageKey.startsWith(`clips/${user.id}/`)) throw new Error("잘못된 파일 경로예요");
  const info = await probeWithFfmpeg(await files.toLocal(storageKey), ffmpegPath());
  await repo.putClip({ id: newId("clip"), userId: user.id, planItemId, sceneIndex, storageKey, durationSec: info.durationSec, hasAudio: info.hasAudio });
  revalidatePath("/studio");
}


/* ---------------- 합격 후기 분석 (팀 도구) ---------------- */

const REVIEW_RESULTS = ["최종 합격", "서류 합격", "불합격", "확인 필요"];

/** 후기 본문을 코드북으로 코딩해 'AI 초안'으로 저장한다. 본문은 저장하지 않는다. */
export async function codeReviewAction(formData: FormData) {
  const user = await requireRole("team");
  const url = String(formData.get("url") || "").trim();
  const text = String(formData.get("text") || "");
  if (!/^https?:\/\//.test(url)) redirect("/upload?reviewError=url");
  if (text.trim().length < 80) redirect("/upload?reviewError=short");
  const dup = (await repo.listCodedReviews()).find((r) => r.meta.url === url);
  if (dup) redirect(`/reviews/${dup.id}?dup=1`);
  const result = String(formData.get("result") || "");
  const meta: trends.ReviewMeta = {
    url,
    sourceName: String(formData.get("sourceName") || "").trim() || hostLabel(url),
    title: String(formData.get("title") || "").trim() || undefined,
    org: String(formData.get("org") || "").trim() || undefined,
    activity: String(formData.get("activity") || "").trim() || undefined,
    field: String(formData.get("field") || "").trim() || undefined,
    result: REVIEW_RESULTS.includes(result) ? result : undefined,
  };
  let coded: trends.CodingResult;
  let failed = false;
  try {
    coded = await trends.codeReviewWithLLM(text, meta, getLLM());
  } catch (e) {
    // AI 호출이 실패해도 작업을 날리지 않게 규칙 기반 초안으로 저장하고 알려 준다
    console.error("[reviews] AI 코딩 실패", e);
    coded = trends.codeReviewByRules(text);
    failed = true;
  }
  const now = new Date().toISOString();
  const r: trends.CodedReview = { id: newId("rv"), meta, ai: { ...coded, codedAt: now }, codebook: trends.CODEBOOK_VERSION, status: "AI 초안", createdBy: user.id, createdAt: now };
  await repo.saveCodedReview(r);
  // 붙여넣은 본문으로 바로 자동 검수 (다른 AI가 다시 채점 → 같으면 완료, 다르면 AI 판정). 본문은 저장하지 않는다
  if (!failed) after(() => autoReview(r.id, text).then(() => undefined, (e) => console.error("[auto] 새 후기 자동 검수 실패", e)));
  revalidatePath("/reviews");
  revalidatePath("/trends");
  redirect(`/reviews/${r.id}${failed ? "?aierror=1" : ""}`);
}

/** 수집 시트 행 중 아직 앱에 없는 것을 검수 대기로 가져온다 (같은 URL이면 건너뜀) */
export async function importSheetAction() {
  await requireRole("team");
  const [sheet, coded] = await Promise.all([loadCurated().catch(() => []), repo.listCodedReviews()]);
  const have = new Set(coded.map((r) => r.meta.url));
  const now = new Date().toISOString();
  let n = 0;
  for (const row of sheet) {
    if (!row.url || have.has(row.url)) continue;
    await repo.saveCodedReview(trends.fromCurated(row, now));
    have.add(row.url);
    n++;
  }
  revalidatePath("/reviews");
  revalidatePath("/trends");
  redirect(`/reviews?imported=${n}`);
}

/** 검수 저장 후 다음 검수 대기로 바로 넘어간다 */
export async function verifyAndNextAction(formData: FormData) {
  formData.set("next", "1");
  return verifyReviewAction(formData);
}

/** 사람이 점수를 확인·수정하고 '검수 완료'로 바꾼다 */
export async function verifyReviewAction(formData: FormData) {
  const user = await requireRole("team");
  const id = String(formData.get("id") || "");
  const r = await repo.getCodedReview(id);
  if (!r) redirect("/reviews");
  // 직접 코딩한 후기는 다른 팀원이 원문과 대조해 검수한다 (README '꼭 지킬 것')
  if (!trends.canVerify(r, user.id)) redirect(`/reviews/${r.id}?own=1`);
  // 빈 값("-") = 언급 없음(null) → 평균에서 빠진다
  const scores = Object.fromEntries(trends.CODES.map((c) => [c, trends.clampMark(formData.get(c))])) as Record<skeleton.RubricCode, trends.Mark>;
  const field = String(formData.get("field") || "").trim();
  if (field) r.meta.field = field;
  const org = String(formData.get("org") || "").trim();
  if (org) r.meta.org = org;
  const activity = String(formData.get("activity") || "").trim();
  if (activity) r.meta.activity = activity;
  const result = String(formData.get("result") || "");
  if (REVIEW_RESULTS.includes(result)) r.meta.result = result;
  r.human = { scores, reviewer: user.nickname, reviewedAt: new Date().toISOString() };
  r.codebook = trends.CODEBOOK_VERSION;
  r.status = "검수 완료";
  await repo.saveCodedReview(r);
  revalidatePath("/reviews");
  revalidatePath("/trends");
  if (formData.get("next")) {
    const next = trends.nextToVerify((await repo.listCodedReviews()).filter((x) => trends.autoState(x) === "needs-human"), user.id, r.id);
    redirect(next ? `/reviews/${next.id}?saved=1` : "/reviews?alldone=1");
  }
  redirect(`/reviews/${r.id}?saved=1`);
}

function hostLabel(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "");
    if (h.includes("linkareer")) return "링커리어 커뮤니티";
    if (h.includes("blog.naver")) return "네이버 블로그";
    if (h.includes("brunch")) return "브런치";
    if (h.includes("campuspick")) return "캠퍼스픽";
    return h;
  } catch {
    return "출처 확인 필요";
  }
}


/* ---------------- 크레딧 충전 · 구독 ---------------- */

/** 결제하기: 크레딧 묶음 또는 구독 시작. 지금은 테스트 결제라 실제 돈이 나가지 않는다 */
export async function buyAction(formData: FormData) {
  const user = await requireUser();
  const item = String(formData.get("item") || "");
  const method = String(formData.get("method") || "card") as billing.PayMethod;
  const back = (e: string) => redirect(`/credits/checkout?item=${encodeURIComponent(item)}&error=${encodeURIComponent(e)}`);
  if (!billing.PAY_METHODS.some((m) => m.id === method)) back("결제 수단을 골라 주세요.");
  if (formData.get("agree") !== "on") back("결제 내용과 환불 안내에 동의해 주세요.");
  const pack = billing.findPack(item);
  const plan = item.startsWith("plan_") ? billing.findPlan(item.slice(5)) : undefined;
  if (!pack && !plan) back("상품을 찾지 못했어요.");
  if (plan) {
    const cur = await syncSubscription(user.id);
    if (cur?.status === "active") back(`이미 ${billing.findPlan(cur.planId)?.name ?? ""} 구독 중이에요. 바꾸려면 먼저 해지해 주세요.`);
  }
  const order: billing.Order = {
    id: newId("ord"),
    userId: user.id,
    kind: pack ? "pack" : "subscription",
    item,
    itemName: pack ? `${pack.name} ${pack.credits}` : `${plan!.name} 구독`,
    amount: pack ? pack.price : plan!.price,
    credits: pack ? pack.credits : plan!.monthlyCredits,
    method,
    provider: payments.id,
    status: "failed",
    createdAt: new Date().toISOString(),
  };
  const res = await payments.charge({ orderId: order.id, amount: order.amount, method, itemName: order.itemName });
  if (!res.ok) {
    await repo.saveOrder(order);
    back(res.reason);
  }
  order.status = "paid";
  order.approvalId = (res as { approvalId: string }).approvalId;
  await repo.saveOrder(order);
  if (pack) {
    await repo.ledger.grant(user.id, pack.credits, "purchase", { idempotencyKey: `order:${order.id}`, refId: order.id, memo: order.itemName });
  } else {
    const sub = billing.startSubscription(user.id, plan!.id, todayISO());
    await repo.saveSubscription(sub);
    await repo.ledger.grant(user.id, plan!.monthlyCredits, "subscription_refill", { idempotencyKey: `sub:${user.id}:${sub.startedAt}`, refId: order.id, memo: `${plan!.name} ${sub.startedAt.slice(0, 7)}` });
  }
  revalidatePath("/", "layout");
  redirect(`/credits?paid=${order.id}`);
}

export async function cancelSubscriptionAction() {
  const user = await requireUser();
  const sub = await repo.getSubscription(user.id);
  if (sub?.status === "active") await repo.saveSubscription(billing.cancelSubscription(sub, new Date()));
  revalidatePath("/", "layout");
  redirect("/credits?canceled=1");
}


/* ---------------- 성과 직접 입력 (인스타 연결 전) ---------------- */

const FORMATS = ["reels", "cardnews", "post"] as const;
const count = (v: FormDataEntryValue | null) => {
  const n = Math.floor(Number(String(v ?? "").replace(/[,\s]/g, "")));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 1_000_000_000) : NaN;
};

/** 내가 올린 게시물의 숫자를 직접 넣는다. 인스타를 연결하기 전에도 실제 성과로 피드백을 받을 수 있게 */
export async function addMediaAction(formData: FormData) {
  const user = await requireUser();
  const back = (e: string) => redirect(`/feedback?error=${encodeURIComponent(e)}#add`);
  const date = String(formData.get("date") || "");
  const format = String(formData.get("format") || "") as (typeof FORMATS)[number];
  const title = String(formData.get("title") || "").trim().slice(0, 80);
  const permalink = String(formData.get("permalink") || "").trim();
  const views = count(formData.get("views"));
  const likes = count(formData.get("likes"));
  const comments = count(formData.get("comments") || "0");
  const saves = count(formData.get("saves") || "0");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayISO()) back("올린 날짜를 오늘이나 그 전으로 넣어 주세요.");
  if (!FORMATS.includes(format)) back("포맷을 골라 주세요.");
  if ([views, likes, comments, saves].some((n) => Number.isNaN(n))) back("숫자 칸에는 0 이상의 숫자만 넣어 주세요.");
  if (permalink && !/^https:\/\/(www\.)?instagram\.com\//.test(permalink)) back("원본 링크는 instagram.com 주소만 넣을 수 있어요.");
  const list = await manualMedia(user.id);
  list.push({ id: newId("m"), date, format, title: title || undefined, permalink: permalink || undefined, views, likes, comments, saves });
  await repo.setManualMedia(user.id, list.slice(-100));
  revalidatePath("/feedback");
  redirect("/feedback?added=1");
}

export async function removeMediaAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id") || "");
  await repo.setManualMedia(user.id, (await manualMedia(user.id)).filter((m) => m.id !== id));
  revalidatePath("/feedback");
  redirect("/feedback");
}

/* ------------------------------------------------------------------ */
/* 관리자: 엑셀 관리 (수집 시트 올리기·되돌리기)                          */
/* ------------------------------------------------------------------ */

/** 엑셀·CSV를 올리면 검사하고 미리보기로 보낸다 (아직 적용 안 함) */
export async function uploadSheetAction(formData: FormData) {
  const user = await requireRole("team");
  const f = formData.get("sheet");
  if (!(f instanceof File) || f.size === 0) redirect("/upload?error=" + encodeURIComponent("파일을 골라 주세요"));
  if (f.size > 10 * 1024 * 1024) redirect("/upload?error=" + encodeURIComponent("파일이 너무 커요 (10MB까지)"));
  const buf = Buffer.from(await f.arrayBuffer());
  let table: trends.SheetTable;
  try {
    table = /\.csv$/i.test(f.name) ? trends.csvToTable(buf.toString("utf8")) : await sheet.xlsxToTable(buf);
  } catch (e) {
    console.error("[sheet] 읽기 실패", e);
    redirect("/upload?error=" + encodeURIComponent("파일을 열지 못했어요. 엑셀(.xlsx)이나 CSV UTF-8로 저장한 파일인지 확인해 주세요."));
  }
  await sheet.savePending(user.id, trends.tableToCsv(table));
  redirect("/upload?preview=1&name=" + encodeURIComponent(f.name));
}

/** 미리보기한 시트를 새 버전으로 적용 */
export async function applySheetAction(formData: FormData) {
  const user = await requireRole("team");
  const pending = await sheet.readPending(user.id);
  if (!pending) redirect("/upload?error=" + encodeURIComponent("미리보기할 파일이 없어요. 다시 올려 주세요."));
  const check = trends.checkSheet(trends.csvToTable(pending));
  if (check.errors.length) redirect("/upload?preview=1");
  const diff = trends.diffSheets(trends.csvToTable((await sheet.activeCsv()).csv), check);
  const before = diff.removed.length + diff.changed.length + diff.unchanged;
  if (before && diff.removed.length / before > trends.BIG_REMOVAL && !formData.get("confirmRemoval")) {
    redirect("/upload?preview=1&needConfirm=1");
  }
  const note = String(formData.get("note") || "").trim().slice(0, 100) || `추가 ${diff.added.length} · 변경 ${diff.changed.length} · 삭제 ${diff.removed.length}`;
  await sheet.publishSheet(trends.tableToCsv(check), user.nickname, note);
  await sheet.savePending(user.id, "");
  revalidatePath("/trends");
  revalidatePath("/reviews");
  redirect("/upload?applied=1");
}

export async function discardSheetAction() {
  const user = await requireRole("team");
  await sheet.savePending(user.id, "");
  redirect("/upload");
}

/** 예전 버전 또는 저장소 기본(data/curated.csv)으로 되돌리기 */
export async function activateSheetAction(formData: FormData) {
  await requireRole("team");
  const key = String(formData.get("key") || "");
  await sheet.activate(key === "repo" ? null : key);
  revalidatePath("/trends");
  revalidatePath("/reviews");
  redirect("/upload?restored=1");
}


/* ───────── 트렌드 자료 (팀): 릴스 형식 라이브러리 · 커뮤니티 해시태그 ───────── */

/** 릴스 화면 녹화 업로드 주소 (팀만). 메모리 저장소면 null → 폼으로 직접 올린다 */
export async function signReelUploadAction(fileName: string) {
  const user = await requireCurator();
  const ext = (fileName.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
  const storageKey = `reels/${user.id}/${newId("rv")}.${ext}`;
  const signedUrl = await files.createUploadUrl(storageKey);
  return signedUrl ? { storageKey, signedUrl } : null;
}

/** 사람 검수: 라벨을 고쳐 승인하거나 거절 */
export async function reviewReelAction(formData: FormData) {
  const user = await requireCurator();
  const id = String(formData.get("id") ?? "");
  const e = await repo.getReelEntry(id);
  if (!e) throw new Error("항목을 찾지 못했어요");
  const decision = formData.get("decision") === "reject" ? "reject" : "approve";
  const base = e.final ?? (e.a?.ok ? e.a.label : e.b?.ok ? e.b.label : undefined);
  const txt = (k: string, max: number, fb = "") => String(formData.get(k) ?? fb).replace(/\s+/g, " ").trim().slice(0, max);
  const label: trends.ReelLabel | undefined = base
    ? { ...base, name: txt("name", 20, base.name) || base.name, hook: txt("hook", 140, base.hook), textStyle: txt("textStyle", 120, base.textStyle), structure: txt("structure", 160, base.structure), example: txt("example", 60, base.example) }
    : undefined;
  if (decision === "approve" && !label) throw new Error("AI 라벨이 없어서 승인할 수 없어요. 거절하고 다시 올려 주세요.");
  await repo.saveReelEntry(trends.humanReview(e, decision, label, user.id, new Date().toISOString()));
  revalidatePath("/trend-lib");
}

/** 라이브러리에서 빼기 (버튼마다 다른 액션: 폼 제출 버튼 값이 서버 액션에 안 실려 와서) */
export async function rejectReelAction(formData: FormData) {
  formData.set("decision", "reject");
  return reviewReelAction(formData);
}

/** 커뮤니티 해시태그 저장 ("공부: #공부계 #공스타" 한 줄에 한 주제) */
export async function saveHashtagsAction(formData: FormData) {
  const user = await requireCurator();
  await saveHashtags(trends.parseHashtagLines(String(formData.get("lines") ?? "")), user.id);
  revalidatePath("/trend-lib");
}
