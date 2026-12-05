import { describe, expect, it } from "vitest";
import { MockLLM, type LLMRequest } from "../src/llm/index.js";
import {
  slideRoles, cardChecks, cardDeckAI, fallbackDeck, normalizeDeck, CAROUSEL_MAX, COVER_MAX,
  postAI, normalizePost, postChecks, HEADLINE_MAX,
  blogAI, blogChecks, blogToText, fallbackBlog, defaultAdLine, BLOG_DEFAULT,
  type ContentBrief, type CardRequest, type BlogMission,
} from "../src/content/index.js";
import { planSchedule, mixForNotice, changeFormat } from "../src/planner/index.js";
import { validatePost, schedulePost, tick, MockPublisher, type ScheduledPost } from "../src/publish/index.js";

const brief: ContentBrief = { activityName: "갤럭시 대학생 서포터즈", format: "cardnews", title: "시험 기간 필수 기능", purpose: "저장되는 정보", product: "갤럭시탭" };
const req: CardRequest = { type: "info", count: 7, notes: "필기 앱으로 PDF에 바로 메모\n분할 화면으로 강의 보면서 필기", hashtags: ["서포터즈"], photoCount: 2 };

describe("카드뉴스", () => {
  it("장 역할: 표지 → 2번째 훅 → 가운데 → 요약 → 행동, 3~10장으로 자른다", () => {
    expect(slideRoles(7)).toEqual(["cover", "hook2", "point", "point", "point", "summary", "cta"]);
    expect(slideRoles(30)).toHaveLength(CAROUSEL_MAX);
    expect(slideRoles(1)).toEqual(["cover", "point", "summary"]);
  });

  it("AI 문구를 받아 장 수·사진 번호를 정리한다 (같은 사진 두 번, 없는 사진 번호는 버림)", async () => {
    let seen: LLMRequest | undefined;
    const slides = Array.from({ length: 9 }, (_, i) => ({ title: `제목 ${i + 1}`, body: "본문", photo: i < 3 ? 0 : 5 }));
    const llm = new MockLLM((r) => ((seen = r), JSON.stringify({ slides, caption: "시험 기간 갤럭시탭 활용법\n#서포터즈" })), "local");
    const r = await cardDeckAI(llm, brief, req);
    expect(r.source).toBe("ai");
    expect(r.value.slides).toHaveLength(7);
    expect(r.value.slides.filter((s) => s.photo === 0)).toHaveLength(1);
    expect(r.value.slides.some((s) => s.photo === 5)).toBe(false);
    expect(seen!.system).toContain("지어내지");
  });

  it("내가 주지 않은 숫자를 넣으면 기본 틀로 (장 번호 1~장 수는 허용)", async () => {
    const slides = Array.from({ length: 7 }, (_, i) => ({ title: i === 2 ? "배터리 37시간" : `${i}단계`, body: "", photo: -1 }));
    const r = await cardDeckAI(new MockLLM(() => JSON.stringify({ slides, caption: "" }), "local"), brief, req);
    expect(r.source).toBe("rules");
    expect(r.note).toContain("37");
    const ok = await cardDeckAI(new MockLLM(() => JSON.stringify({ slides: slides.map((s, i) => ({ ...s, title: `${i + 1}단계` })), caption: "" }), "local"), brief, req);
    expect(ok.source).toBe("ai");
  });

  it("점검: 첫 장이 길거나 10장을 넘으면 알려 준다", () => {
    const d = fallbackDeck(brief, "steps", 7, req.notes);
    d.slides[0]!.title = "가".repeat(COVER_MAX + 5);
    d.slides.push(...Array.from({ length: 5 }, () => ({ role: "point" as const, title: "x", body: "" })));
    const c = cardChecks(d);
    expect(c.some((x) => x.includes("첫 장"))).toBe(true);
    expect(c.some((x) => x.includes("10장"))).toBe(true);
  });

  it("모양이 깨진 답은 버린다", () => {
    expect(normalizeDeck({ slides: [] }, req)).toBeUndefined();
    expect(normalizeDeck("x", req)).toBeUndefined();
  });
});

describe("게시물 (한 장)", () => {
  const img = { mediaType: "image/jpeg" as const, data: "AA==" };
  const post = { ...brief, format: "post" as const };
  it("사진 모드: 고른 사진 번호·위치를 정리하고, 카드 모드는 가운데", () => {
    const p = normalizePost({ pick: 9, headline: "시험 끝!", sub: "", body: "x", position: "left", caption: "c", why: "", question: "" }, "photo", 3)!;
    expect(p.pick).toBe(0);
    expect(p.position).toBe("bottom");
    expect(p.body).toBe("");
    expect(normalizePost({ pick: 0, headline: "h", sub: "s", body: "본문", position: "top", caption: "c", why: "", question: "" }, "card", 0)!.position).toBe("center");
  });
  it("문구가 사진을 많이 가리면·캡션 첫 줄이 길면 알려 준다", () => {
    const c = postChecks({ mode: "photo", headline: "가".repeat(HEADLINE_MAX + 3), sub: "", body: "", caption: "가".repeat(50) });
    expect(c.some((x) => x.includes("가리면"))).toBe(true);
    expect(c.some((x) => x.includes("첫 줄"))).toBe(true);
  });
  it("지어낸 숫자는 막고, 해시태그는 붙인다", async () => {
    const bad = await postAI(new MockLLM(() => JSON.stringify({ pick: 1, why: "", headline: "3시간 전시", sub: "", body: "", position: "top", caption: "전시", question: "" }), "local"), post, "photo", "전시 보러 감", ["서포터즈"], [img, img]);
    expect(bad.source).toBe("rules");
    let seen: LLMRequest | undefined;
    const ok = await postAI(new MockLLM((r) => ((seen = r), JSON.stringify({ pick: 1, why: "색이 선명", headline: "시험 끝, 전시", sub: "", body: "", position: "top", caption: "시험 끝나고 전시\n\n친구랑 갔어요\n좋았어요", question: "" })), "local"), post, "photo", "전시 보러 감", ["서포터즈"], [img, img]);
    expect(ok.source).toBe("ai");
    expect(ok.value.pick).toBe(1);
    expect(ok.value.caption).toContain("#서포터즈");
    expect(seen!.system).toContain("가리");
  });
  it("사진 없이 사진 모드면 기본 문구", async () => {
    const r = await postAI(new MockLLM(() => "{}", "local"), post, "photo", "", [], []);
    expect(r.source).toBe("rules");
    expect(r.value.question).not.toBe("");
  });
});

describe("블로그", () => {
  const m: BlogMission = { keyword: "갤럭시탭", keywordTimes: 3, minChars: 300, minPhotos: 2, adLine: defaultAdLine("갤럭시 대학생 서포터즈", "삼성") };
  it("광고 표기는 본문 첫 줄, 사진 자리는 [사진 n]", () => {
    const d = fallbackBlog({ ...brief, format: "blog" }, m, "도서관에서 썼어요.", 2);
    const t = blogToText(d);
    expect(t.split("\n")[0]).toContain("[광고]");
    expect(t).toContain("[사진 1]");
  });
  it("점검: 글자 수·키워드·광고 표기·빈칸", () => {
    const d = fallbackBlog({ ...brief, format: "blog" }, m, "", 2);
    const c = blogChecks(d, m, 2);
    expect(c.find((x) => x.label === "광고 표기")!.ok).toBe(true);
    expect(c.find((x) => x.label === "제목 키워드")!.ok).toBe(true);
    expect(c.find((x) => x.label === "빈칸")!.ok).toBe(false);
    const noAd = blogChecks({ ...d, adLine: "" }, { ...m, adLine: "" }, 2);
    expect(noAd.find((x) => x.label === "광고 표기")!.ok).toBe(false);
  });
  it("AI 원고: 빠진 사진은 마지막 문단에, 지어낸 숫자는 막는다 (사진 번호는 숫자 검사에서 뺌)", async () => {
    const good = { title: "갤럭시탭 후기", intro: "갤럭시탭을 써 봤어요", sections: [{ heading: "첫인상", body: "가벼웠어요", photos: [0] }, { heading: "써 보니", body: "갤럭시탭으로 필기", photos: [] }], outro: "끝", tags: ["갤럭시탭"], question: "" };
    const r = await blogAI(new MockLLM(() => JSON.stringify(good), "local"), { ...brief, format: "blog" }, m, "도서관에서 써 봤어요", "", [], 2);
    expect(r.source).toBe("ai");
    expect(r.value.sections.at(-1)!.photos).toContain(1);
    const bad = { ...good, sections: [{ heading: "첫인상", body: "무게 500g", photos: [] }, ...good.sections.slice(1)] };
    const r2 = await blogAI(new MockLLM(() => JSON.stringify(bad), "local"), { ...brief, format: "blog" }, m, "도서관에서 써 봤어요", "", [], 2);
    expect(r2.source).toBe("rules");
  });
  it("기본값", () => expect(BLOG_DEFAULT.minChars).toBeGreaterThan(0));
});

describe("일정: 블로그", () => {
  it("공고에 블로그가 있으면 블로그를 섞고, 없으면 넣지 않는다", () => {
    const base = { today: "2026-12-01", deadline: "2026-12-31", maxContents: 10 };
    expect(planSchedule(base).items.some((i) => i.format === "blog")).toBe(false);
    const p = planSchedule({ ...base, mix: mixForNotice("네이버 블로그 포스팅 월 2회") });
    expect(p.items.some((i) => i.format === "blog")).toBe(true);
  });
  it("형식을 여러 번 바꿔도 제목 꼬리가 쌓이지 않는다", () => {
    let p = planSchedule({ today: "2026-12-01", deadline: "2026-12-31" });
    const id = p.items.find((i) => i.kind === "content")!.id;
    p = changeFormat(changeFormat(p, id, "blog"), id, "cardnews");
    expect(p.items.find((i) => i.id === id)!.title.match(/변경/g)).toHaveLength(1);
  });
});

describe("게시: 여러 장(캐러셀)", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const base = { id: "p1", userId: "u", igUserId: "ig", caption: "c", publishAt: "2026-12-01T01:00:00Z" };
  it("2~10장만", () => {
    expect(validatePost({ ...base, mediaType: "CAROUSEL", mediaUrl: "https://a/1", mediaUrls: ["https://a/1"] }, now).join()).toContain("2~10장");
    expect(validatePost({ ...base, mediaType: "CAROUSEL", mediaUrl: "https://a/1", mediaUrls: ["https://a/1", "https://a/2"] }, now)).toEqual([]);
  });
  it("tick이 캐러셀 컨테이너를 만들고 게시한다", async () => {
    const post: ScheduledPost = schedulePost({ ...base, mediaType: "CAROUSEL", mediaUrl: "https://a/1", mediaUrls: ["https://a/1", "https://a/2"] }, now);
    const mock = new MockPublisher();
    let ps = [post];
    const t = new Date("2026-12-01T01:01:00Z");
    for (let i = 0; i < 3; i++) {
      ps = await tick(ps, t, mock, async () => "tok");
      if (ps[0]!.status === "container_created") mock.statuses.set(ps[0]!.containerId!, "FINISHED");
    }
    expect(ps[0]!.status).toBe("published");
    expect(ps[0]!.log.map((l) => l.message)).toContain("이미지 처리 완료");
  });
});

describe("게시: 첫 댓글 자동 달기", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const base = { id: "p2", userId: "u", igUserId: "ig", caption: "c", publishAt: "2026-12-01T01:00:00Z", mediaType: "REELS" as const, mediaUrl: "https://a/v.mp4" };
  const run = async (mock: MockPublisher, p: ScheduledPost, at: string, n = 4) => {
    let ps = [p];
    for (let i = 0; i < n; i++) {
      ps = await tick(ps, new Date(at), mock, async () => "tok");
      if (ps[0]!.status === "container_created") mock.statuses.set(ps[0]!.containerId!, "FINISHED");
    }
    return ps[0]!;
  };
  it("게시 후 정한 시간이 지나면 댓글을 단다", async () => {
    const mock = new MockPublisher();
    const p = schedulePost({ ...base, firstComment: { text: "#서포터즈 더 보기는 프로필 링크", delayMin: 30, status: "pending" } }, now);
    const a = await run(mock, p, "2026-12-01T01:01:00Z");
    expect(a.status).toBe("commenting");
    expect(mock.comments).toHaveLength(0);
    const b = await run(mock, a, "2026-12-01T01:32:00Z", 1);
    expect(b.status).toBe("published");
    expect(b.firstComment!.status).toBe("done");
    expect(mock.comments[0]!.message).toContain("#서포터즈");
  });
  it("댓글 권한이 없으면 게시물은 성공으로 두고 댓글만 실패 + 다시 연결 안내", async () => {
    const mock = new MockPublisher();
    mock.failComment = true;
    const p = schedulePost({ ...base, firstComment: { text: "hi", delayMin: 0, status: "pending" } }, now);
    const a = await run(mock, p, "2026-12-01T01:01:00Z");
    expect(a.status).toBe("published");
    expect(a.firstComment!.status).toBe("failed");
    expect(a.firstComment!.error).toContain("다시 연결");
  });
  it("댓글 대기 중 취소하면 댓글만 취소", async () => {
    const { cancelPost } = await import("../src/publish/index.js");
    const mock = new MockPublisher();
    const p = schedulePost({ ...base, firstComment: { text: "hi", delayMin: 60, status: "pending" } }, now);
    const a = await run(mock, p, "2026-12-01T01:01:00Z");
    const c = cancelPost(a, new Date("2026-12-01T01:05:00Z"));
    expect(c.status).toBe("published");
    expect(c.firstComment!.status).toBe("failed");
  });
});
