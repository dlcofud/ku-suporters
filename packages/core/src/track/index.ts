/** 추적 링크(프로필·스토리용 짧은 링크) 순수 함수 — 서버 의존 없음 */
/** 목적지 주소 확인: http(s)만, 우리 짧은 링크로 다시 돌아오는 주소는 막는다 */
export function checkTarget(raw: string, ownHost?: string): { ok: true; url: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (!v) return { ok: false, error: "이동할 주소를 넣어 주세요" };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    return { ok: false, error: "주소 모양이 아니에요" };
  }
  if (!["http:", "https:"].includes(u.protocol)) return { ok: false, error: "http·https 주소만 넣을 수 있어요" };
  if (ownHost && u.host === ownHost && u.pathname.startsWith("/r/")) return { ok: false, error: "짧은 링크를 다시 짧은 링크로 만들 수는 없어요" };
  if (u.href.length > 2000) return { ok: false, error: "주소가 너무 길어요" };
  return { ok: true, url: u.href };
}

/** 목적지에 UTM 꼬리표를 붙인다 (이미 있으면 그대로 둔다) — 목적지 쪽 분석 도구에서도 어디서 왔는지 보이게 */
export function withUtm(target: string, o: { placement: string; content?: string }): string {
  const u = new URL(target);
  const set = (k: string, v: string) => {
    if (!u.searchParams.has(k)) u.searchParams.set(k, v);
  };
  set("utm_source", "instagram");
  set("utm_medium", o.placement === "story" ? "story" : o.placement === "bio" ? "profile" : "social");
  set("utm_campaign", "supportlab");
  if (o.content) set("utm_content", o.content);
  return u.href;
}

/** 링크 미리보기 봇(인스타·카톡 등)은 클릭으로 세지 않는다 */
export function deviceOf(ua: string): "bot" | "mobile" | "desktop" {
  if (/bot|crawl|spider|facebookexternalhit|kakaotalk-scrap|slackbot|discordbot|preview|headless/i.test(ua)) return "bot";
  return /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : "desktop";
}
