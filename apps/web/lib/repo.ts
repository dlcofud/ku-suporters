/**
 * 저장소 계층.
 *  - SUPABASE_URL + SUPABASE_SECRET_KEY 가 있으면 Supabase (DB + Storage)
 *  - 없으면 서버 메모리 + 로컬 디스크 (개발·데모용, 서버를 다시 켜면 초기화)
 * 화면과 액션은 이 파일의 repo / files 만 쓰고, 어느 쪽인지 신경 쓰지 않는다.
 * Supabase는 서버에서 secret 키로만 접근한다(브라우저에 키를 내려보내지 않는다).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { credits, type contribution as C, type notice as N, type planner as P, type skeleton as S, type publish as PB, type feedback as F, type content as CT, type account as A, trends as T, type apply as AP, type billing as B } from "@supportlab/core";

/* ------------------------------------------------------------------ */
/* 타입                                                                 */
/* ------------------------------------------------------------------ */

export interface User {
  id: string;
  nickname: string;
  /** 로그인 아이디. 예전에 닉네임만으로 가입한 계정은 없을 수 있다 (계정 설정에서 정함) */
  loginId?: string;
  createdAt: string;
  ig?: { userId: string; username?: string; accessToken: string };
  /** 공식 연결 없이 아이디만 등록한 인스타 계정 (연결돼 있으면 ig.username과 같다) */
  igHandle?: string;
}

export interface Activity {
  id: string;
  userId: string;
  name: string;
  sourceUrl?: string;
  analysis: N.NoticeAnalysis;
  guides: N.ActionGuide[];
  plan?: P.Plan;
  skeleton?: S.Skeleton;
  /** 계정 관리: 지금 프로필(옮겨 적은 값). 예전 계정 만들기 결과가 남아 있을 수 있다 */
  accountKit?: A.AccountState;
  /** 지원서 코치와의 대화 + 문항별 글 */
  application?: AP.Application;
  createdAt: string;
}

export interface Clip {
  id: string;
  userId: string;
  planItemId: string;
  sceneIndex: number;
  storageKey: string;
  durationSec: number;
  hasAudio: boolean;
}

export interface Render {
  id: string;
  userId: string;
  planItemId: string;
  storageKey: string;
  totalSec: number;
  createdAt: string;
}

/** 추적 링크 (프로필·스토리용 짧은 링크) */
export interface TrackLink {
  code: string;
  userId: string;
  planItemId?: string;
  target: string;
  label?: string;
  placement: "bio" | "story" | "other";
  createdAt: string;
}
export interface TrackStats {
  total: number;
  week: number;
  /** 유입 경로별 (instagram.com 등) */
  refs: Record<string, number>;
}

export class LoginIdTakenError extends Error {
  constructor() {
    super("이미 쓰고 있는 아이디예요");
  }
}

export interface Repo {
  readonly kind: "memory" | "supabase";
  ledger: credits.CreditLedger;
  /** creds를 주면 아이디·비밀번호 해시도 함께 저장한다. 아이디가 이미 있으면 LoginIdTakenError */
  createUser(nickname: string, creds?: { loginId: string; passwordHash: string }): Promise<User>;
  getUser(id: string): Promise<User | undefined>;
  /** 로그인할 때 쓴다: 아이디로 사용자와 비밀번호 해시를 찾는다 */
  findLogin(loginId: string): Promise<{ user: User; passwordHash?: string } | undefined>;
  getPasswordHash(userId: string): Promise<string | undefined>;
  /** 아이디(처음 정할 때만)와 비밀번호 해시를 저장한다 */
  setCredentials(userId: string, c: { loginId?: string; passwordHash: string }): Promise<void>;
  setNickname(userId: string, nickname: string): Promise<void>;
  setUserIg(id: string, ig: NonNullable<User["ig"]>): Promise<void>;
  /** 공식 연결을 끊는다 (토큰을 지우고 아이디는 남긴다) */
  clearUserIg(id: string): Promise<void>;
  /** 공식 연결 없이 아이디만 등록·변경한다. null이면 지운다 */
  setIgHandle(id: string, handle: string | null): Promise<void>;
  latestActivity(userId: string): Promise<Activity | undefined>;
  /** 최신순 */
  listActivities(userId: string): Promise<Activity[]>;
  saveActivity(a: Activity): Promise<void>;
  getScenes(userId: string, planItemId: string): Promise<CT.Scene[] | undefined>;
  setScenes(userId: string, planItemId: string, scenes: CT.Scene[]): Promise<void>;
  listClips(userId: string, planItemId: string): Promise<Clip[]>;
  putClip(c: Clip): Promise<void>;
  listRenders(userId: string, planItemId: string): Promise<Render[]>;
  getRender(id: string): Promise<Render | undefined>;
  addRender(r: Render): Promise<void>;
  listPosts(userId: string): Promise<PB.ScheduledPost[]>;
  listActivePosts(): Promise<PB.ScheduledPost[]>;
  savePosts(posts: PB.ScheduledPost[]): Promise<void>;
  listContributions(filter: { userId?: string; statuses?: C.ContributionStatus[] }): Promise<C.Contribution[]>;
  getContribution(id: string): Promise<C.Contribution | undefined>;
  saveContribution(c: C.Contribution): Promise<void>;
  /** 인스타를 연결하지 않은 사용자가 직접 입력한 게시물 성과 (DB 테이블 이름은 예전 그대로 demo_media) */
  getManualMedia(userId: string): Promise<F.MediaMetrics[] | undefined>;
  setManualMedia(userId: string, media: F.MediaMetrics[]): Promise<void>;
  /** DB가 응답하는지 가볍게 확인한다 (무료 Supabase 자동 멈춤 방지용 /api/health) */
  ping(): Promise<void>;
  /** 크레딧 원장 항목 (사용 내역) */
  ledgerEntries(userId: string): Promise<credits.LedgerEntry[]>;
  saveOrder(o: B.Order): Promise<void>;
  listOrders(userId: string): Promise<B.Order[]>;
  getSubscription(userId: string): Promise<B.Subscription | undefined>;
  saveSubscription(s: B.Subscription): Promise<void>;
  /** 팀이 코딩한 합격 후기 (최신순) */
  listCodedReviews(): Promise<T.CodedReview[]>;
  getCodedReview(id: string): Promise<T.CodedReview | undefined>;
  saveCodedReview(r: T.CodedReview): Promise<void>;
  deleteCodedReview(id: string): Promise<void>;
  /** 요즘 릴스 형식 라이브러리 */
  listReelEntries(): Promise<T.ReelEntry[]>;
  getReelEntry(id: string): Promise<T.ReelEntry | undefined>;
  saveReelEntry(e: T.ReelEntry): Promise<void>;
  createTrackLink(l: TrackLink): Promise<void>;
  getTrackLink(code: string): Promise<TrackLink | undefined>;
  listTrackLinks(userId: string): Promise<TrackLink[]>;
  deleteTrackLink(userId: string, code: string): Promise<void>;
  addTrackClick(code: string, referrerHost: string | null, device: string): Promise<void>;
  trackStats(codes: string[]): Promise<Record<string, TrackStats>>;
}

export interface FileStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  /** 파일 내용 읽기 (없으면 undefined). 캐시를 쓰지 않는다 */
  read(key: string): Promise<Buffer | undefined>;
  /** ffmpeg 처리용 로컬 경로 (Supabase면 임시 폴더로 내려받는다) */
  toLocal(key: string): Promise<string>;
  /** 외부(인스타 서버 포함)에서 받을 수 있는 https 주소. 메모리 모드에서는 undefined */
  signedUrl(key: string, seconds: number): Promise<string | undefined>;
  /** 메모리 모드의 파일 경로 */
  localPath(key: string): string;
  remove(key: string): Promise<void>;
  /** 브라우저가 직접 올릴 수 있는 서명 업로드 주소. 메모리 모드에서는 undefined */
  createUploadUrl(key: string): Promise<string | undefined>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATA_DIR = process.env.SUPPORTLAB_DATA_DIR || "/tmp/supportlab";

/* ------------------------------------------------------------------ */
/* 메모리 구현                                                          */
/* ------------------------------------------------------------------ */

class MemoryRepo implements Repo {
  readonly kind = "memory" as const;
  private users = new Map<string, User>();
  private activities = new Map<string, Activity>();
  private scenes = new Map<string, CT.Scene[]>();
  private clips: Clip[] = [];
  private renders: Render[] = [];
  private posts: PB.ScheduledPost[] = [];
  private contributions = new Map<string, C.Contribution>();
  private demo = new Map<string, F.MediaMetrics[]>();
  private coded = new Map<string, T.CodedReview>();
  private reels = new Map<string, T.ReelEntry>();
  private orders: B.Order[] = [];
  private subs = new Map<string, B.Subscription>();
  private creditStore = new credits.MemoryCreditStore();
  ledger = new credits.CreditLedger(this.creditStore);
  async ping() {}
  async ledgerEntries(u: string) {
    return this.creditStore.list(u);
  }
  async saveOrder(o: B.Order) {
    this.orders.push(o);
  }
  async listOrders(u: string) {
    return this.orders.filter((o) => o.userId === u).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  async getSubscription(u: string) {
    return this.subs.get(u);
  }
  async saveSubscription(x: B.Subscription) {
    this.subs.set(x.userId, x);
  }

  private hashes = new Map<string, string>();
  async createUser(nickname: string, creds?: { loginId: string; passwordHash: string }) {
    if (creds && [...this.users.values()].some((x) => x.loginId === creds.loginId)) throw new LoginIdTakenError();
    const u: User = { id: randomUUID(), nickname, loginId: creds?.loginId, createdAt: new Date().toISOString() };
    this.users.set(u.id, u);
    if (creds) this.hashes.set(u.id, creds.passwordHash);
    return u;
  }
  async findLogin(loginId: string) {
    const user = [...this.users.values()].find((x) => x.loginId === loginId);
    return user ? { user, passwordHash: this.hashes.get(user.id) } : undefined;
  }
  async getPasswordHash(userId: string) {
    return this.hashes.get(userId);
  }
  async setCredentials(userId: string, c: { loginId?: string; passwordHash: string }) {
    const u = this.users.get(userId);
    if (!u) return;
    if (c.loginId && !u.loginId) {
      if ([...this.users.values()].some((x) => x.loginId === c.loginId)) throw new LoginIdTakenError();
      u.loginId = c.loginId;
    }
    this.hashes.set(userId, c.passwordHash);
  }
  async setNickname(userId: string, nickname: string) {
    const u = this.users.get(userId);
    if (u) u.nickname = nickname;
  }
  async getUser(id: string) {
    return this.users.get(id);
  }
  async setUserIg(id: string, ig: NonNullable<User["ig"]>) {
    const u = this.users.get(id);
    if (u) {
      u.ig = ig;
      u.igHandle = ig.username ?? u.igHandle;
    }
  }
  async clearUserIg(id: string) {
    const u = this.users.get(id);
    if (u) {
      u.igHandle = u.ig?.username ?? u.igHandle;
      u.ig = undefined;
    }
  }
  async setIgHandle(id: string, handle: string | null) {
    const u = this.users.get(id);
    if (u) u.igHandle = handle ?? undefined;
  }
  async latestActivity(userId: string) {
    return (await this.listActivities(userId))[0];
  }
  async listActivities(userId: string) {
    return [...this.activities.values()].filter((a) => a.userId === userId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map((a) => structuredClone(a));
  }
  async saveActivity(a: Activity) {
    this.activities.set(a.id, structuredClone(a));
  }
  async getScenes(u: string, i: string) {
    return this.scenes.get(`${u}:${i}`);
  }
  async setScenes(u: string, i: string, s: CT.Scene[]) {
    this.scenes.set(`${u}:${i}`, s);
  }
  async listClips(u: string, i: string) {
    return this.clips.filter((c) => c.userId === u && c.planItemId === i);
  }
  async putClip(c: Clip) {
    this.clips = this.clips.filter((x) => !(x.userId === c.userId && x.planItemId === c.planItemId && x.sceneIndex === c.sceneIndex));
    this.clips.push(c);
  }
  async listRenders(u: string, i: string) {
    return this.renders.filter((r) => r.userId === u && r.planItemId === i);
  }
  async getRender(id: string) {
    return this.renders.find((r) => r.id === id);
  }
  async addRender(r: Render) {
    this.renders.push(r);
  }
  async listPosts(u: string) {
    return this.posts.filter((p) => p.userId === u);
  }
  async listActivePosts() {
    return this.posts.filter((p) => !["published", "failed", "canceled"].includes(p.status));
  }
  async savePosts(posts: PB.ScheduledPost[]) {
    for (const p of posts) {
      const i = this.posts.findIndex((x) => x.id === p.id);
      if (i >= 0) this.posts[i] = p;
      else this.posts.push(p);
    }
  }
  async listContributions(f: { userId?: string; statuses?: C.ContributionStatus[] }) {
    return [...this.contributions.values()].filter((c) => (!f.userId || c.userId === f.userId) && (!f.statuses || f.statuses.includes(c.status)));
  }
  async getContribution(id: string) {
    return this.contributions.get(id);
  }
  async saveContribution(c: C.Contribution) {
    this.contributions.set(c.id, c);
  }
  async getManualMedia(u: string) {
    return this.demo.get(u);
  }
  async setManualMedia(u: string, m: F.MediaMetrics[]) {
    this.demo.set(u, m);
  }
  async listCodedReviews() {
    return [...this.coded.values()].map(T.upgradeCoded).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  async getCodedReview(id: string) {
    const r = this.coded.get(id);
    return r && T.upgradeCoded(r);
  }
  async saveCodedReview(r: T.CodedReview) {
    this.coded.set(r.id, r);
  }
  async deleteCodedReview(id: string) {
    this.coded.delete(id);
  }
  async listReelEntries() {
    return [...this.reels.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  async getReelEntry(id: string) {
    return this.reels.get(id);
  }
  async saveReelEntry(e: T.ReelEntry) {
    this.reels.set(e.id, e);
  }
  private links = new Map<string, TrackLink>();
  private clicks: { code: string; at: string; ref: string | null }[] = [];
  async createTrackLink(l: TrackLink) {
    this.links.set(l.code, l);
  }
  async getTrackLink(code: string) {
    return this.links.get(code);
  }
  async listTrackLinks(userId: string) {
    return [...this.links.values()].filter((l) => l.userId === userId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  async deleteTrackLink(userId: string, code: string) {
    if (this.links.get(code)?.userId === userId) this.links.delete(code);
  }
  async addTrackClick(code: string, ref: string | null) {
    this.clicks.push({ code, at: new Date().toISOString(), ref });
  }
  async trackStats(codes: string[]) {
    return statsOf(this.clicks.filter((c) => codes.includes(c.code)), codes);
  }
}

class LocalFiles implements FileStore {
  localPath(key: string) {
    return join(DATA_DIR, "files", key);
  }
  async put(key: string, data: Buffer) {
    const p = this.localPath(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data);
  }
  async read(key: string) {
    return readFile(this.localPath(key)).catch(() => undefined);
  }
  async toLocal(key: string) {
    return this.localPath(key);
  }
  async signedUrl() {
    return undefined;
  }
  async remove() {
    /* 데모에서는 그대로 둔다 */
  }
  async createUploadUrl() {
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Supabase 구현                                                        */
/* ------------------------------------------------------------------ */

function statsOf(rows: { code: string; at: string; ref: string | null }[], codes: string[]): Record<string, TrackStats> {
  const weekAgo = Date.now() - 7 * 86400_000;
  const out: Record<string, TrackStats> = Object.fromEntries(codes.map((c) => [c, { total: 0, week: 0, refs: {} }]));
  for (const r of rows) {
    const s = out[r.code];
    if (!s) continue;
    s.total++;
    if (new Date(r.at).getTime() >= weekAgo) s.week++;
    const k = r.ref || "직접·앱";
    s.refs[k] = (s.refs[k] ?? 0) + 1;
  }
  return out;
}

function must<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`Supabase ${what}: ${r.error.message}`);
  return r.data;
}

class SupabaseCreditStore implements credits.CreditStore {
  constructor(private sb: SupabaseClient) {}
  private toEntry(r: Record<string, unknown>): credits.LedgerEntry {
    return {
      id: r.id as string,
      userId: r.user_id as string,
      amount: r.amount as number,
      reason: r.reason as credits.CreditReason,
      status: r.status as credits.EntryStatus,
      idempotencyKey: (r.idempotency_key as string) ?? undefined,
      refId: (r.ref_id as string) ?? undefined,
      memo: (r.memo as string) ?? undefined,
      createdAt: r.created_at as string,
    };
  }
  async list(userId: string) {
    const rows = must(await this.sb.from("credit_ledger").select("*").eq("user_id", userId), "ledger.list");
    return (rows ?? []).map((r) => this.toEntry(r));
  }
  async findByKey(userId: string, key: string) {
    const rows = must(await this.sb.from("credit_ledger").select("*").eq("user_id", userId).eq("idempotency_key", key).limit(1), "ledger.find");
    return rows?.[0] ? this.toEntry(rows[0]) : undefined;
  }
  async insert(e: credits.LedgerEntry) {
    must(
      await this.sb.from("credit_ledger").insert({
        id: e.id, user_id: e.userId, amount: e.amount, reason: e.reason, status: e.status,
        idempotency_key: e.idempotencyKey ?? null, ref_id: e.refId ?? null, memo: e.memo ?? null, created_at: e.createdAt,
      }),
      "ledger.insert",
    );
  }
  async update(id: string, patch: Partial<Pick<credits.LedgerEntry, "status" | "amount" | "memo">>) {
    must(await this.sb.from("credit_ledger").update(patch).eq("id", id), "ledger.update");
  }
}

class SupabaseRepo implements Repo {
  readonly kind = "supabase" as const;
  ledger: credits.CreditLedger;
  private creditStore: SupabaseCreditStore;
  constructor(private sb: SupabaseClient) {
    this.creditStore = new SupabaseCreditStore(sb);
    this.ledger = new credits.CreditLedger(this.creditStore);
  }
  async ping() {
    // 행을 읽지 않고 개수만 묻는 가장 가벼운 요청
    must(await this.sb.from("app_users").select("id", { count: "exact", head: true }), "ping");
  }
  async ledgerEntries(u: string) {
    return this.creditStore.list(u);
  }
  async saveOrder(o: B.Order) {
    must(await this.sb.from("orders").insert({ id: o.id, user_id: o.userId, data: o, created_at: o.createdAt }), "orders.save");
  }
  async listOrders(u: string) {
    const r = must(await this.sb.from("orders").select("data").eq("user_id", u).order("created_at", { ascending: false }).limit(100), "orders.list");
    return (r ?? []).map((x) => x.data as B.Order);
  }
  async getSubscription(u: string) {
    const r = must(await this.sb.from("subscriptions").select("data").eq("user_id", u).maybeSingle(), "subs.get");
    return (r?.data as B.Subscription | undefined) ?? undefined;
  }
  async saveSubscription(x: B.Subscription) {
    must(await this.sb.from("subscriptions").upsert({ user_id: x.userId, data: x, updated_at: new Date().toISOString() }), "subs.save");
  }
  private toUser(r: Record<string, unknown>): User {
    return {
      id: r.id as string,
      nickname: r.nickname as string,
      loginId: (r.login_id as string) ?? undefined,
      createdAt: r.created_at as string,
      ig: r.ig_user_id && r.ig_access_token ? { userId: r.ig_user_id as string, username: (r.ig_username as string) ?? undefined, accessToken: r.ig_access_token as string } : undefined,
      igHandle: (r.ig_username as string) ?? undefined,
    };
  }
  async createUser(nickname: string, creds?: { loginId: string; passwordHash: string }) {
    const res = await this.sb.from("app_users").insert({ nickname, login_id: creds?.loginId ?? null, password_hash: creds?.passwordHash ?? null }).select("*").single();
    if (res.error?.code === "23505") throw new LoginIdTakenError();
    return this.toUser(must(res, "users.create"));
  }
  async findLogin(loginId: string) {
    const r = must(await this.sb.from("app_users").select("*").eq("login_id", loginId).maybeSingle(), "users.login");
    return r ? { user: this.toUser(r), passwordHash: (r.password_hash as string) ?? undefined } : undefined;
  }
  async getPasswordHash(userId: string) {
    const r = must(await this.sb.from("app_users").select("password_hash").eq("id", userId).maybeSingle(), "users.hash");
    return (r?.password_hash as string) ?? undefined;
  }
  async setCredentials(userId: string, c: { loginId?: string; passwordHash: string }) {
    const patch: Record<string, string> = { password_hash: c.passwordHash };
    if (c.loginId) patch.login_id = c.loginId;
    // 아이디는 처음 정할 때만 (이미 있으면 바꾸지 않는다)
    let q = this.sb.from("app_users").update(patch).eq("id", userId);
    if (c.loginId) q = q.is("login_id", null);
    const res = await q;
    if (res.error?.code === "23505") throw new LoginIdTakenError();
    must(res, "users.creds");
  }
  async setNickname(userId: string, nickname: string) {
    must(await this.sb.from("app_users").update({ nickname }).eq("id", userId), "users.nickname");
  }
  async getUser(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const r = must(await this.sb.from("app_users").select("*").eq("id", id).maybeSingle(), "users.get");
    return r ? this.toUser(r) : undefined;
  }
  async setUserIg(id: string, ig: NonNullable<User["ig"]>) {
    must(await this.sb.from("app_users").update({ ig_user_id: ig.userId, ig_username: ig.username ?? null, ig_access_token: ig.accessToken }).eq("id", id), "users.ig");
  }
  async clearUserIg(id: string) {
    must(await this.sb.from("app_users").update({ ig_user_id: null, ig_access_token: null }).eq("id", id), "users.ig.clear");
  }
  async setIgHandle(id: string, handle: string | null) {
    must(await this.sb.from("app_users").update({ ig_username: handle }).eq("id", id), "users.ig.handle");
  }
  private toActivity(a: Record<string, any>): Activity {
    return {
      id: a.id, userId: a.user_id, name: a.name, sourceUrl: a.source_url ?? undefined, analysis: a.analysis, guides: a.guides ?? [],
      plan: a.plan ?? undefined, skeleton: a.skeleton ?? undefined, accountKit: a.account_kit ?? undefined, application: a.application ?? undefined, createdAt: a.created_at,
    } as Activity;
  }
  async latestActivity(userId: string) {
    return (await this.listActivities(userId, 1))[0];
  }
  async listActivities(userId: string, limit = 30) {
    const r = must(await this.sb.from("activities").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(limit), "activities.list");
    return (r ?? []).map((a: Record<string, any>) => this.toActivity(a));
  }
  async saveActivity(a: Activity) {
    must(
      await this.sb.from("activities").upsert({
        id: a.id, user_id: a.userId, name: a.name, source_url: a.sourceUrl ?? null, analysis: a.analysis, guides: a.guides,
        plan: a.plan ?? null, skeleton: a.skeleton ?? null, account_kit: a.accountKit ?? null, application: a.application ?? null, created_at: a.createdAt,
      }),
      "activities.save",
    );
  }
  async getScenes(u: string, i: string) {
    const r = must(await this.sb.from("scene_plans").select("scenes").eq("user_id", u).eq("plan_item_id", i).maybeSingle(), "scenes.get");
    return (r?.scenes as CT.Scene[] | undefined) ?? undefined;
  }
  async setScenes(u: string, i: string, s: CT.Scene[]) {
    must(await this.sb.from("scene_plans").upsert({ user_id: u, plan_item_id: i, scenes: s, updated_at: new Date().toISOString() }), "scenes.set");
  }
  async listClips(u: string, i: string) {
    const r = must(await this.sb.from("content_clips").select("*").eq("user_id", u).eq("plan_item_id", i), "clips.list");
    return (r ?? []).map((c) => ({ id: c.id, userId: c.user_id, planItemId: c.plan_item_id, sceneIndex: c.scene_index, storageKey: c.storage_key, durationSec: Number(c.duration_sec), hasAudio: c.has_audio }));
  }
  async putClip(c: Clip) {
    must(await this.sb.from("content_clips").delete().eq("user_id", c.userId).eq("plan_item_id", c.planItemId).eq("scene_index", c.sceneIndex), "clips.replace");
    must(
      await this.sb.from("content_clips").insert({ id: c.id, user_id: c.userId, plan_item_id: c.planItemId, scene_index: c.sceneIndex, storage_key: c.storageKey, duration_sec: c.durationSec, has_audio: c.hasAudio }),
      "clips.insert",
    );
  }
  private toRender(r: Record<string, unknown>): Render {
    return { id: r.id as string, userId: r.user_id as string, planItemId: r.plan_item_id as string, storageKey: r.storage_key as string, totalSec: Number(r.total_sec), createdAt: r.created_at as string };
  }
  async listRenders(u: string, i: string) {
    const r = must(await this.sb.from("renders").select("*").eq("user_id", u).eq("plan_item_id", i).order("created_at"), "renders.list");
    return (r ?? []).map((x) => this.toRender(x));
  }
  async getRender(id: string) {
    const r = must(await this.sb.from("renders").select("*").eq("id", id).maybeSingle(), "renders.get");
    return r ? this.toRender(r) : undefined;
  }
  async addRender(r: Render) {
    must(await this.sb.from("renders").insert({ id: r.id, user_id: r.userId, plan_item_id: r.planItemId, storage_key: r.storageKey, total_sec: r.totalSec, created_at: r.createdAt }), "renders.add");
  }
  async listPosts(u: string) {
    const r = must(await this.sb.from("scheduled_posts").select("data").eq("user_id", u).order("publish_at"), "posts.list");
    return (r ?? []).map((x) => x.data as PB.ScheduledPost);
  }
  async listActivePosts() {
    const r = must(await this.sb.from("scheduled_posts").select("data").not("status", "in", "(published,failed,canceled)"), "posts.active");
    return (r ?? []).map((x) => x.data as PB.ScheduledPost);
  }
  async savePosts(posts: PB.ScheduledPost[]) {
    if (!posts.length) return;
    must(
      await this.sb.from("scheduled_posts").upsert(
        posts.map((p) => ({ id: p.id, user_id: p.userId, plan_item_id: p.planItemId ?? null, status: p.status, publish_at: p.publishAt, data: p, updated_at: new Date().toISOString() })),
      ),
      "posts.save",
    );
  }
  async listContributions(f: { userId?: string; statuses?: C.ContributionStatus[] }) {
    let q = this.sb.from("contributions").select("data").order("created_at");
    if (f.userId) q = q.eq("user_id", f.userId);
    if (f.statuses) q = q.in("status", f.statuses);
    const r = must(await q, "contributions.list");
    return (r ?? []).map((x) => x.data as C.Contribution);
  }
  async getContribution(id: string) {
    const r = must(await this.sb.from("contributions").select("data").eq("id", id).maybeSingle(), "contributions.get");
    return (r?.data as C.Contribution | undefined) ?? undefined;
  }
  async saveContribution(c: C.Contribution) {
    must(
      await this.sb.from("contributions").upsert({ id: c.id, user_id: c.userId, activity_key: c.activityId, activity_name: c.activityName, status: c.status, data: c, updated_at: new Date().toISOString() }),
      "contributions.save",
    );
  }
  async getManualMedia(u: string) {
    const r = must(await this.sb.from("demo_media").select("media").eq("user_id", u).maybeSingle(), "demo.get");
    return (r?.media as F.MediaMetrics[] | undefined) ?? undefined;
  }
  async setManualMedia(u: string, m: F.MediaMetrics[]) {
    must(await this.sb.from("demo_media").upsert({ user_id: u, media: m }), "demo.set");
  }
  async listCodedReviews() {
    const r = must(await this.sb.from("coded_reviews").select("data").order("created_at", { ascending: false }).limit(500), "coded.list");
    // 코드북 1판(0점 = 언급 없음)으로 저장된 후기는 읽을 때 2판으로 바꾼다 (저장된 값은 그대로)
    return (r ?? []).map((x) => T.upgradeCoded(x.data as T.CodedReview));
  }
  async getCodedReview(id: string) {
    const r = must(await this.sb.from("coded_reviews").select("data").eq("id", id).maybeSingle(), "coded.get");
    return r?.data ? T.upgradeCoded(r.data as T.CodedReview) : undefined;
  }
  async saveCodedReview(c: T.CodedReview) {
    must(
      await this.sb.from("coded_reviews").upsert({
        id: c.id,
        url: c.meta.url,
        status: c.status,
        // created_by는 사용자 uuid 열이라, 시트에서 가져온 행("sheet")처럼 사람이 아닌 경우 비워 둔다 (data에는 그대로 남음)
        created_by: UUID_RE.test(c.createdBy) ? c.createdBy : null,
        data: c,
        created_at: c.createdAt,
        updated_at: new Date().toISOString(),
      }),
      "coded.save",
    );
  }
  async deleteCodedReview(id: string) {
    must(await this.sb.from("coded_reviews").delete().eq("id", id), "coded.delete");
  }
  async listReelEntries() {
    const r = must(await this.sb.from("reel_formats").select("data").order("created_at", { ascending: false }).limit(300), "reels.list");
    return (r ?? []).map((x) => x.data as T.ReelEntry);
  }
  async getReelEntry(id: string) {
    const r = must(await this.sb.from("reel_formats").select("data").eq("id", id).maybeSingle(), "reels.get");
    return (r?.data as T.ReelEntry | undefined) ?? undefined;
  }
  async saveReelEntry(e: T.ReelEntry) {
    must(
      await this.sb.from("reel_formats").upsert({
        id: e.id,
        status: e.status,
        source_url: e.sourceUrl ?? null,
        created_by: UUID_RE.test(e.createdBy) ? e.createdBy : null,
        data: e,
        created_at: e.createdAt,
        updated_at: new Date().toISOString(),
      }),
      "reels.save",
    );
  }
  async createTrackLink(l: TrackLink) {
    must(await this.sb.from("track_links").insert({ code: l.code, user_id: l.userId, plan_item_id: l.planItemId ?? null, target: l.target, label: l.label ?? null, placement: l.placement, created_at: l.createdAt }), "links.create");
  }
  private static linkRow(r: Record<string, unknown>): TrackLink {
    return { code: String(r.code), userId: String(r.user_id), planItemId: (r.plan_item_id as string) ?? undefined, target: String(r.target), label: (r.label as string) ?? undefined, placement: r.placement as TrackLink["placement"], createdAt: String(r.created_at) };
  }
  async getTrackLink(code: string) {
    const r = must(await this.sb.from("track_links").select("*").eq("code", code).maybeSingle(), "links.get");
    return r ? SupabaseRepo.linkRow(r) : undefined;
  }
  async listTrackLinks(userId: string) {
    const r = must(await this.sb.from("track_links").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200), "links.list");
    return (r ?? []).map((x) => SupabaseRepo.linkRow(x));
  }
  async deleteTrackLink(userId: string, code: string) {
    must(await this.sb.from("track_links").delete().eq("code", code).eq("user_id", userId), "links.delete");
  }
  async addTrackClick(code: string, referrerHost: string | null, device: string) {
    must(await this.sb.from("track_clicks").insert({ code, referrer_host: referrerHost, device }), "links.click");
  }
  async trackStats(codes: string[]) {
    if (!codes.length) return {};
    const since = new Date(Date.now() - 90 * 86400_000).toISOString();
    const r = must(await this.sb.from("track_clicks").select("code,at,referrer_host").in("code", codes).gte("at", since).limit(20000), "links.stats");
    return statsOf((r ?? []).map((x) => ({ code: String(x.code), at: String(x.at), ref: (x.referrer_host as string) ?? null })), codes);
  }
}

class SupabaseFiles implements FileStore {
  constructor(private sb: SupabaseClient, private bucket = "media") {}
  localPath(key: string) {
    return join(DATA_DIR, "cache", key);
  }
  async put(key: string, data: Buffer, contentType: string) {
    const { error } = await this.sb.storage.from(this.bucket).upload(key, data, { contentType, upsert: true });
    if (error) throw new Error(`Storage 업로드 실패: ${error.message}`);
  }
  async read(key: string) {
    const { data, error } = await this.sb.storage.from(this.bucket).download(key);
    if (error || !data) return undefined;
    return Buffer.from(await data.arrayBuffer());
  }
  async toLocal(key: string) {
    const p = this.localPath(key);
    if (existsSync(p)) return p;
    const { data, error } = await this.sb.storage.from(this.bucket).download(key);
    if (error || !data) throw new Error(`Storage 다운로드 실패: ${error?.message}`);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, Buffer.from(await data.arrayBuffer()));
    return p;
  }
  async signedUrl(key: string, seconds: number) {
    const { data, error } = await this.sb.storage.from(this.bucket).createSignedUrl(key, seconds);
    if (error) throw new Error(`서명 URL 실패: ${error.message}`);
    return data.signedUrl;
  }
  async remove(key: string) {
    await this.sb.storage.from(this.bucket).remove([key]);
  }
  async createUploadUrl(key: string) {
    const { data, error } = await this.sb.storage.from(this.bucket).createSignedUploadUrl(key);
    if (error) throw new Error(`업로드 주소 실패: ${error.message}`);
    return data.signedUrl;
  }
}

/* ------------------------------------------------------------------ */
/* 선택                                                                 */
/* ------------------------------------------------------------------ */

const g = globalThis as unknown as { __slRepo?: { repo: Repo; files: FileStore } };
if (!g.__slRepo) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    g.__slRepo = { repo: new SupabaseRepo(sb), files: new SupabaseFiles(sb) };
  } else {
    g.__slRepo = { repo: new MemoryRepo(), files: new LocalFiles() };
  }
}
export const repo = g.__slRepo!.repo;
export const files = g.__slRepo!.files;

/** 추측할 수 없는 ID (시간 + 암호학적 난수 12자). 주소에 들어가는 ID도 있어서 Math.random을 쓰지 않는다 */
export const newId = (p: string) => `${p}_${Date.now().toString(36)}${randomBytes(9).toString("base64url")}`;

export function todayISO(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

