/**
 * 홈페이지에서 바로 쓰는 지원서 돕기 (브라우저에서도 쓸 수 있는 순수 함수).
 *  - 글자 수 세는 방식: 사이트마다 공백 포함 / 공백 제외 / 바이트(한글 2 또는 3)로 다르게 센다
 *  - 구글폼 페이지에서 문항 읽기 (페이지에 들어 있는 폼 데이터를 읽는다)
 *  - 글에서 세는 방식 힌트 찾기 ("공백 포함 500자", "1000byte")
 */
import { parseCharLimit } from "../skeleton/index.js";
import type { FormField, FormParse, FormQuestion } from "./form.js";

export type CountMode = "chars" | "no-space" | "bytes2" | "bytes3";

export const COUNT_MODES: { id: CountMode; label: string; hint: string }[] = [
  { id: "chars", label: "공백 포함", hint: "띄어쓰기·줄바꿈도 한 글자 (가장 흔해요)" },
  { id: "no-space", label: "공백 제외", hint: "띄어쓰기·줄바꿈은 안 셈" },
  { id: "bytes2", label: "바이트 (한글 2)", hint: "한글 2, 영문·숫자·공백 1, 줄바꿈 2" },
  { id: "bytes3", label: "바이트 (한글 3)", hint: "UTF-8: 한글 3, 영문 1" },
];

export function countText(s: string, mode: CountMode = "chars"): number {
  if (mode === "no-space") return [...s.replace(/\s/g, "")].length;
  if (mode === "bytes3") return new TextEncoder().encode(s.replace(/\r?\n/g, "\n")).length;
  if (mode === "bytes2") {
    let n = 0;
    for (const ch of s.replace(/\r\n/g, "\n")) n += ch === "\n" ? 2 : ch.codePointAt(0)! < 0x80 ? 1 : 2;
    return n;
  }
  return [...s].length;
}

/** 글자 수 제한을 한글 글자 기준으로 대략 바꾼다 (AI에게 길이를 알려 줄 때) */
export function charBudget(limit: number, mode: CountMode = "chars"): number {
  if (mode === "bytes2") return Math.floor(limit / 2);
  if (mode === "bytes3") return Math.floor(limit / 3);
  if (mode === "no-space") return Math.round(limit * 1.2);
  return limit;
}

/** 제한을 넘으면 문장 끝에서 자른다 */
export function clampByMode(text: string, limit: number | undefined, mode: CountMode = "chars"): string {
  if (!limit || countText(text, mode) <= limit) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countText(chars.slice(0, mid).join(""), mode) <= limit) lo = mid;
    else hi = mid - 1;
  }
  const cut = chars.slice(0, lo).join("");
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("다."), cut.lastIndexOf("요."), cut.lastIndexOf("\n"));
  return lastStop > cut.length * 0.6 ? cut.slice(0, lastStop + (cut[lastStop] === "다" || cut[lastStop] === "요" ? 2 : 1)).trim() : cut.trim();
}

/** 글 속 힌트로 세는 방식을 짐작한다. 모르면 undefined */
export function detectCountMode(text: string): CountMode | undefined {
  if (/공백\s*(제외|미포함|불포함)|띄어쓰기\s*(제외|미포함)/.test(text)) return "no-space";
  if (/\d{2,5}\s*(byte|바이트|bytes)/i.test(text)) return "bytes2";
  if (/공백\s*포함|띄어쓰기\s*포함/.test(text)) return "chars";
  return undefined;
}

/* ---------------- 구글폼 ---------------- */

const PRIVATE = /성명|이름|생년월일|휴대폰|핸드폰|연락처|전화|이메일|e-?mail|주소|주민|개인정보|학번|계좌/i;
/** 구글폼 문항 종류: 0 단답, 1 장문, 2 객관식, 3 드롭다운, 4 체크박스, 5 척도, 7 그리드, 8 구역, 9 날짜, 10 시간, 11 이미지, 12 동영상, 13 파일 */
const SKIP = new Set([8, 11, 12]);

function limitFromValidation(item: unknown[]): number | undefined {
  // item[4][0][4] = [[종류, 하위종류, [값]]] 형태. 202 = 최대 글자 수
  const v = (((item[4] as unknown[] | undefined)?.[0] as unknown[] | undefined)?.[4] as unknown[] | undefined) ?? [];
  for (const rule of v) {
    if (Array.isArray(rule) && rule[1] === 202 && Array.isArray(rule[2]) && typeof rule[2][0] === "string") return Number(rule[2][0]) || undefined;
    if (Array.isArray(rule) && rule[1] === 202 && Array.isArray(rule[2]) && typeof rule[2][0] === "number") return rule[2][0];
  }
  return undefined;
}

/** 구글폼 페이지 HTML → 문항. 폼이 아니면 undefined */
export function parseGoogleForm(html: string): (FormParse & { countHint?: CountMode }) | undefined {
  const m = html.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*([\s\S]*?);\s*<\/script>/);
  if (!m) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(m[1]!);
  } catch {
    return undefined;
  }
  const root = (data as unknown[])?.[1] as unknown[] | undefined;
  const items = (root?.[1] as unknown[][] | undefined) ?? [];
  const title = typeof root?.[8] === "string" ? (root[8] as string) : typeof (data as unknown[])?.[3] === "string" ? ((data as unknown[])[3] as string) : undefined;
  const questions: FormQuestion[] = [];
  const fields: FormField[] = [];
  let all = "";
  for (const it of items) {
    if (!Array.isArray(it)) continue;
    const t = typeof it[1] === "string" ? it[1].replace(/\s+/g, " ").trim() : "";
    const desc = typeof it[2] === "string" ? it[2].replace(/\s+/g, " ").trim() : "";
    const type = typeof it[3] === "number" ? it[3] : -1;
    all += ` ${t} ${desc}`;
    if (!t || SKIP.has(type) || PRIVATE.test(t)) continue;
    const limit = limitFromValidation(it) ?? parseCharLimit(`${t} ${desc}`);
    if (type === 1 || (type === 0 && limit !== undefined)) {
      questions.push({ text: (desc && !t.includes(desc) ? `${t} — ${desc}` : t).slice(0, 400), charLimit: limit });
    } else {
      const opts = ((((it[4] as unknown[] | undefined)?.[0] as unknown[] | undefined)?.[1] as unknown[] | undefined) ?? [])
        .map((o) => (Array.isArray(o) && typeof o[0] === "string" ? o[0] : ""))
        .filter(Boolean)
        .slice(0, 6);
      fields.push({ title: t.slice(0, 80), detail: [desc, opts.length ? `보기: ${opts.join(", ")}` : ""].filter(Boolean).join(" · ").slice(0, 200) });
    }
  }
  return { title: title?.slice(0, 80), questions, fields, countHint: detectCountMode(all) };
}
