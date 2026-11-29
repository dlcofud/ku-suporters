import { trends } from "@supportlab/core";
import { files } from "./repo";

/**
 * 주제별 커뮤니티 해시태그 (팀이 '트렌드 자료' 화면에서 고친다).
 * 표를 새로 만들지 않고 Storage에 JSON 하나로 둔다.
 */
const KEY = "config/hashtags.json";

/** 처음 쓸 때의 후보 (팀이 X에서 실제로 활발한지 확인하고 고친다) */
export const STARTER_HASHTAGS: trends.HashtagTopic[] = [
  { word: "공부", tags: ["공부계", "공스타", "열품타"] },
  { word: "새내기", tags: ["새내기", "대학생"] },
  { word: "대학생", tags: ["대학생", "대학생계"] },
  { word: "자취", tags: ["자취요리", "자취생"] },
  { word: "카페", tags: ["카공"] },
];

export async function loadHashtags(): Promise<trends.HashtagTopic[]> {
  const b = await files.read(KEY).catch(() => undefined);
  if (!b) return STARTER_HASHTAGS;
  try {
    const v = JSON.parse(b.toString("utf8")) as { topics?: trends.HashtagTopic[] };
    return Array.isArray(v.topics) ? v.topics : STARTER_HASHTAGS;
  } catch {
    return STARTER_HASHTAGS;
  }
}

export async function saveHashtags(topics: trends.HashtagTopic[], by: string): Promise<void> {
  await files.put(KEY, Buffer.from(JSON.stringify({ topics, by, at: new Date().toISOString() })), "application/json");
}
