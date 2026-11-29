import { describe, expect, it } from "vitest";
import { trends, content } from "../src/index.js";

describe("릴스 형식 카드", () => {
  it("모든 형식은 컷 수와 장면 수가 같고 3컷 이상", () => {
    for (const f of trends.REEL_FORMATS) {
      expect(f.beats.length).toBe(f.cuts.length);
      expect(f.cuts.length).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(trends.REEL_FORMATS.map((f) => f.id)).size).toBe(trends.REEL_FORMATS.length);
  });

  it("목표 길이에 맞춰 컷을 늘이고 합이 맞는다", () => {
    const f = trends.reelFormat("list3")!;
    const cuts = trends.formatCuts(f, 20);
    expect(cuts).toHaveLength(f.cuts.length);
    expect(Math.round(cuts.reduce((s, x) => s + x, 0) * 10) / 10).toBe(20);
    expect(Math.min(...cuts)).toBeGreaterThanOrEqual(0.5);
  });

  it("형식에서 장면을 만들면 첫 장면은 훅, 마지막은 마무리, {p}가 채워진다", () => {
    const f = trends.reelFormat("pov")!;
    const s = trends.scenesFromFormat(f, "무선 이어폰");
    expect(s[0]!.role).toBe("hook");
    expect(s.at(-1)!.role).toBe("cta");
    expect(s.some((x) => x.what.includes("무선 이어폰") || x.onScreenText.includes("무선 이어폰"))).toBe(true);
    expect(s.every((x) => !x.what.includes("{p}") && !x.onScreenText.includes("{p}"))).toBe(true);
  });
});

describe("X 트렌드", () => {
  it("검색식: 한국어 원글만, 여러 단어는 OR, 띄어쓰기는 따옴표", () => {
    expect(trends.buildXQuery(["자취요리", "자취 꿀팁", "자취요리", "a"])).toBe("(자취요리 OR (자취 꿀팁)) lang:ko -is:retweet -is:reply -has:links");
    expect(trends.buildXQuery(["새내기AI"])).toBe("(새내기 AI) lang:ko -is:retweet -is:reply -has:links");
    expect(trends.splitCompound("갤럭시S26리뷰")).toEqual(["갤럭시", "S26", "리뷰"]);
    expect(trends.buildXQuery(["시험기간"])).toBe("시험기간 lang:ko -is:retweet -is:reply -has:links");
    expect(trends.buildXQuery([" "])).toBe("");
  });

  it("발췌에서 @아이디와 링크를 지운다", () => {
    expect(trends.cleanExcerpt("@abc 이거 진짜 됨 https://t.co/x ㅋㅋ")).toBe("이거 진짜 됨 ㅋㅋ");
  });

  const posts: trends.XPost[] = [
    { id: "1", text: "자취요리 10분컷 편의점 계란으로 끝 ㅋㅋ", likes: 10, reposts: 1, replies: 0, quotes: 0, bookmarks: 3 },
    { id: "2", text: "자취요리 편의점 조합 미쳤음 계란 올리면 끝", likes: 50, reposts: 5, replies: 2, quotes: 1, bookmarks: 10 },
    { id: "3", text: "@someone 자취요리 레시피 공유해요 편의점 계란 활용법이에요", likes: 1, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
  ];

  it("반응 좋은 순으로 정리하고 자주 나온 표현을 뽑는다", () => {
    const s = trends.summarizeX(posts, ["자취요리"], "q", "2026-11-29");
    expect(s.top[0]!.id).toBe("2");
    expect(s.top[0]!.url).toBe("https://x.com/i/web/status/2");
    expect(s.phrases).toContain("편의점");
    expect(s.phrases).not.toContain("자취요리");
    expect(s.top.every((p) => !p.excerpt.includes("@"))).toBe(true);
    expect(s.style[0]).toMatch(/평균/);
    expect(s.count).toBe(3);
  });

  it("관심 단어와 겹치는 글이 좋아요 많은 글보다 위로, 거친 말·자모 표현은 뺀다", () => {
    const ps: trends.XPost[] = [
      { id: "a", text: "새내기 따먹기 ㅈㄴ 웃김 ㅈㄴ", likes: 1600, reposts: 100, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "b", text: "새내기 때 AI로 시간표 짜봤는데 이거 진짜 편함", likes: 12, reposts: 1, replies: 0, quotes: 0, bookmarks: 2 },
      { id: "c", text: "새내기 친구 만들기 ㅈㄴ 어렵다", likes: 300, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "d", text: "새내기 시간표 꿀팁 공유함", likes: 40, reposts: 0, replies: 0, quotes: 0, bookmarks: 1 },
    ];
    const s = trends.summarizeX(ps, ["새내기"], "q", "t", 6, ["시간표", "AI"]);
    expect(s.top[0]!.id).toBe("b");
    expect(s.top[0]!.why).toEqual(["시간표", "ai"]);
    expect(s.top.map((p) => p.id)).not.toContain("a");
    expect(s.phrases).not.toContain("ㅈㄴ");
    expect(s.dropped).toBeGreaterThan(0);
  });

  it("말투: 반말 위주·ㅋㅋ를 알아챈다", () => {
    const style = trends.describeStyle(posts);
    expect(style.join(" ")).toMatch(/반말/);
    expect(style.join(" ")).toMatch(/ㅋㅋ/);
  });

  it("공식 최근 검색을 부르고 지표를 읽는다", async () => {
    let called = "";
    const fakeFetch = (async (url: URL, init?: RequestInit) => {
      called = String(url);
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
      return new Response(JSON.stringify({ data: [{ id: "9", text: "안녕", public_metrics: { like_count: 3, retweet_count: 1, reply_count: 0, quote_count: 0, bookmark_count: 2 } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await trends.searchRecentX("tok", "자취 lang:ko", { maxResults: 5, fetchImpl: fakeFetch });
    expect(called).toContain("/2/tweets/search/recent");
    expect(called).toContain("max_results=10");
    expect(r[0]).toMatchObject({ id: "9", likes: 3, reposts: 1, bookmarks: 2 });
  });

  it("에러면 XApiError (상태 코드 포함)", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ title: "Unauthorized" }), { status: 401 })) as unknown as typeof fetch;
    await expect(trends.searchRecentX("bad", "q", { fetchImpl: fakeFetch })).rejects.toMatchObject({ status: 401 });
  });
});

describe("촬영 가이드에 형식·말투 반영", () => {
  const brief: content.ShootBrief = {
    activityName: "갤럭시 대학생 서포터즈",
    title: "자취 요리",
    purpose: "",
    product: "갤럭시",
    idea: "편의점 재료로 10분 요리",
    refLinks: [],
    trendFormat: { name: "POV 상황극", hook: "POV 자막", textStyle: "큰 자막", structure: "상황→해결", beats: ["상황", "해결"] },
    trendTone: { style: ["반말·음슴체가 많아요"], phrases: ["편의점"], examples: ["계란 올리면 끝"] },
  } as unknown as content.ShootBrief;

  it("프롬프트에 형식과 말투(복사 금지)가 들어간다", () => {
    const p = content.buildShootPrompt(brief, { ref: 0, mood: 0, subject: 0 });
    expect(p.user).toContain("POV 상황극");
    expect(p.user).toContain("말투예시_복사금지");
    expect(p.system).toContain("그대로 쓰지 않습니다");
  });

  it("AI가 안 되면 형식 장면으로 대신한다", async () => {
    const f = trends.reelFormat("pov")!;
    const fb = trends.scenesFromFormat(f, "갤럭시");
    const broken = { model: "x", tier: "free", vision: false, complete: async () => { throw new Error("down"); } } as never;
    const r = await content.planShootAI(broken, { ...brief, fallbackScenes: fb }, { ref: [], mood: [], subject: [] });
    expect(r.source).toBe("rules");
    expect(r.value.scenes).toEqual(fb);
  });
});

describe("비슷한 말 · 일부만 맞아도 가져오기", () => {
  it("입력 → 개념 단어 (쉼표·띄어쓰기·붙여 쓴 말 모두)", () => {
    expect(trends.conceptWords(["새내기AI, 시간표"])).toEqual(["새내기", "AI", "시간표"]);
  });

  it("기본 사전 + AI 비슷한 말을 합친다", () => {
    const c = trends.withSynonyms(["새내기", "AI"], { 새내기: ["새내기들"] });
    expect(c[0]!.alts[0]).toBe("새내기들");
    expect(c[1]!.alts).toContain("인공지능");
  });

  it("3개 이상이면 하나 빠져도 되는 검색식", () => {
    expect(trends.needOf(1)).toBe(1);
    expect(trends.needOf(2)).toBe(2);
    expect(trends.needOf(3)).toBe(2);
    const q = trends.buildConceptQuery([{ word: "새내기", alts: ["신입생"] }, { word: "AI", alts: [] }, { word: "시간표", alts: ["수강신청"] }]);
    expect(q).toBe("(((새내기 OR 신입생) AI) OR ((새내기 OR 신입생) (시간표 OR 수강신청)) OR (AI (시간표 OR 수강신청))) lang:ko -is:retweet -is:reply -has:links");
  });

  it("너무 길면 비슷한 말을 줄여 512자 안으로", () => {
    const long = Array.from({ length: 4 }, (_, i) => ({ word: `단어${i}길게길게`, alts: ["비슷한말하나둘", "비슷한말셋넷다", "비슷한말여섯일", "비슷한말여덟아"] }));
    expect(trends.buildConceptQuery(long).length).toBeLessThanOrEqual(512);
  });

  it("많이 맞을수록 위로, 비슷한 말도 맞은 걸로 친다", () => {
    const concepts = trends.withSynonyms(["새내기", "AI", "시간표"]);
    const ps: trends.XPost[] = [
      { id: "1", text: "새내기 때 진짜 많이 울었음 그래도 행복", likes: 900, reposts: 10, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "2", text: "신입생 수강신청 챗GPT한테 물어보니까 시간표 깔끔", likes: 3, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
    ];
    const s = trends.summarizeX(ps, ["새내기 AI 시간표"], "q", "t", 6, [], concepts);
    expect(s.top[0]!.id).toBe("2");
    expect(s.top[0]!.hits).toEqual(["새내기", "AI", "시간표"]);
  });

  it("AI 비슷한 말: 짧게 정리, 자모 줄임말 제외", async () => {
    const llm = { model: "f", tier: "paid", complete: async () => ({ text: JSON.stringify({ 새내기: ["신입생", "ㅅㄴㄱ", "새터"], AI: "x" }), model: "f", inputTokens: 1, outputTokens: 1 }) } as never;
    expect(await trends.synonymsWithLLM(llm, ["새내기", "AI"])).toEqual({ 새내기: ["신입생", "새터"] });
  });
});

describe("검색 품질", () => {
  it("영문은 단어 경계로만: feat 속 ai는 안 맞음", () => {
    expect(trends.hasWord("△feat. 제언", "AI")).toBe(false);
    expect(trends.hasWord("AI 비서한테 맡김", "ai")).toBe(true);
    expect(trends.hasWord("챗GPT로 시간표", "GPT")).toBe(true);
  });

  it("AI 관련도 0점 글은 빼고, 높은 글이 위로", () => {
    const concepts = trends.withSynonyms(["새내기", "AI"]);
    const ps: trends.XPost[] = [
      { id: "news", text: "KAIST 새내기 전형 폐지 AI 교육 발표 이게 무슨 뜻인지", likes: 2300, reposts: 600, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "life", text: "새내기인데 AI로 과제 정리하니까 살 것 같음", likes: 4, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "spam", text: "새내기 AI 부업 월 300 링크는 프로필", likes: 50, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
    ];
    const s = trends.summarizeX(ps, ["새내기 AI"], "q", "t", 6, [], concepts, { news: 1, life: 3, spam: 0 });
    expect(s.top.map((p) => p.id)).toEqual(["life", "news"]);
  });

  it("AI 관련도 답 읽기 (범위 밖 값은 자른다)", async () => {
    const llm = { model: "f", tier: "paid", complete: async () => ({ text: JSON.stringify({ scores: [{ id: "a", s: 5 }, { id: "b", s: 0 }, { id: 3, s: 1 }] }), model: "f", inputTokens: 1, outputTokens: 1 }) } as never;
    expect(await trends.relevanceWithLLM(llm, [{ id: "a", text: "x" }], { words: ["새내기"], account: "" })).toEqual({ a: 3, b: 0 });
  });
});

describe("커뮤니티 해시태그", () => {
  it("관리 화면 글 ↔ 주제 목록", () => {
    const t = trends.parseHashtagLines("공부: #공부계 #공스타, 열품타\n잘못된 줄\n자취：#자취요리 #!!\n빈칸:");
    expect(t).toEqual([{ word: "공부", tags: ["공부계", "공스타", "열품타"] }, { word: "자취", tags: ["자취요리"] }]);
    expect(trends.formatHashtagLines(t)).toBe("공부: #공부계 #공스타 #열품타\n자취: #자취요리");
  });

  it("검색 개념(비슷한 말 포함)에 맞는 해시태그만", () => {
    const topics = [{ word: "공부", tags: ["공부계", "공스타"] }, { word: "자취", tags: ["자취요리"] }];
    expect(trends.tagsFor(topics, trends.withSynonyms(["시험"]))).toEqual([]);
    expect(trends.tagsFor(topics, [{ word: "새내기", alts: ["공부"] }])).toEqual(["공부계", "공스타"]);
  });

  it("검색식에 해시태그 묶음이 OR로 붙는다", () => {
    const q = trends.buildConceptQuery([{ word: "공부", alts: [] }], 1, ["공부계", "공스타"]);
    expect(q).toBe("(공부 OR (#공부계 OR #공스타)) lang:ko -is:retweet -is:reply -has:links");
  });

  it("해시태그 글은 단어가 안 맞아도 남고 위로", () => {
    const ps: trends.XPost[] = [
      { id: "a", text: "오늘 열품타 10시간 찍음 #공부계", likes: 2, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
      { id: "b", text: "공부 하기 싫다 진짜로 오늘은", likes: 30, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
    ];
    const s = trends.summarizeX(ps, ["공부"], "q", "t", 6, [], [{ word: "공부", alts: [] }], undefined, ["공부계"]);
    expect(s.top.map((p) => p.id)).toEqual(["a", "b"]);
    expect(s.top[0]!.tags).toEqual(["공부계"]);
  });
});
