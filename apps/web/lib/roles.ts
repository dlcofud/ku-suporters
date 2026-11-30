import { auth } from "@supportlab/core";
import { files } from "./repo";

/**
 * 권한 명단 = 서버 환경 변수(ADMIN_LOGIN_IDS · TEAM_LOGIN_IDS) + 계정 설정에서 관리자가 추가한 아이디.
 * - 환경 변수에 있는 아이디는 화면에서 뺄 수 없다 (처음 관리자 · 잠김 방지).
 * - 화면에서 추가한 명단은 표를 새로 만들지 않고 Storage에 JSON 하나로 둔다.
 */
const KEY = "config/roles.json";
const TTL = 30_000;

export interface RoleConfig {
  admins: string[];
  team: string[];
  by?: string;
  at?: string;
}

let cache: { at: number; cfg: RoleConfig } | undefined;

export async function loadRoleConfig(): Promise<RoleConfig> {
  if (cache && Date.now() - cache.at < TTL) return cache.cfg;
  let cfg: RoleConfig = { admins: [], team: [] };
  const b = await files.read(KEY).catch(() => undefined);
  if (b) {
    try {
      const v = JSON.parse(b.toString("utf8")) as Partial<RoleConfig>;
      const ids = (x: unknown) => [...auth.parseIdList(Array.isArray(x) ? x.join(",") : "")];
      cfg = { admins: ids(v.admins), team: ids(v.team), by: v.by, at: v.at };
    } catch {
      /* 깨진 파일은 무시 (환경 변수 명단만 씀) */
    }
  }
  cache = { at: Date.now(), cfg };
  return cfg;
}

export async function saveRoleConfig(cfg: RoleConfig, by: string): Promise<void> {
  const next: RoleConfig = { admins: [...new Set(cfg.admins)], team: [...new Set(cfg.team)], by, at: new Date().toISOString() };
  await files.put(KEY, Buffer.from(JSON.stringify(next)), "application/json");
  cache = { at: Date.now(), cfg: next };
}

export function envRoleLists() {
  return { admins: auth.parseIdList(process.env.ADMIN_LOGIN_IDS), team: auth.parseIdList(process.env.TEAM_LOGIN_IDS) };
}

export async function roleLists(): Promise<{ admins: Set<string>; team: Set<string> }> {
  const env = envRoleLists();
  const cfg = await loadRoleConfig();
  return { admins: new Set([...env.admins, ...cfg.admins]), team: new Set([...env.team, ...cfg.team]) };
}
