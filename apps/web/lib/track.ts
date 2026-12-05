import { randomBytes } from "node:crypto";

/** 추적 링크 코드: 추측하기 어려운 7자 (숫자·영문 대소문자) */
const ALPHA = "23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
export function makeCode(n = 7): string {
  const b = randomBytes(n);
  return [...b].map((x) => ALPHA[x % ALPHA.length]).join("");
}

export { checkTarget, withUtm, deviceOf } from "@supportlab/core/track";
