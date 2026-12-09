/** 인스타 릴스 링크·Apify 결과 읽기 (순수 함수) */
export interface ReelMeta {
  caption?: string;
  views?: number;
  likes?: number;
  comments?: number;
  durationSec?: number;
  music?: string;
  owner?: string;
}

/** 인스타 릴스·게시물 링크만 (짧은 코드까지) */
export function reelShortcode(raw: string): string | undefined {
  try {
    const u = new URL(raw.trim());
    if (!/(^|\.)instagram\.com$/.test(u.hostname)) return undefined;
    const m = u.pathname.match(/^\/(?:[\w.]+\/)?(?:reel|reels|p)\/([\w-]{5,40})/);
    return m?.[1];
  } catch {
    return undefined;
  }
}

/** 영상 주소는 인스타·페이스북 CDN이나 Apify 저장소만 받는다 (다른 곳으로 요청이 새지 않게) */
export function safeVideoUrl(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return undefined;
    return /(^|\.)(cdninstagram\.com|fbcdn\.net|apify\.com)$/.test(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Apify 결과 한 줄에서 영상 주소와 정보 꺼내기 (Actor마다 이름이 조금씩 달라 여러 이름을 본다) */
export function readReelItem(item: Record<string, unknown>): { videoUrl?: string; meta: ReelMeta } {
  const music = item.musicInfo as Record<string, unknown> | undefined;
  const videoUrl = safeVideoUrl(item.videoUrl) ?? safeVideoUrl(item.downloadedVideo) ?? safeVideoUrl(item.video_url) ?? safeVideoUrl((item.media as Record<string, unknown> | undefined)?.videoUrl);
  return {
    videoUrl,
    meta: {
      caption: typeof item.caption === "string" ? item.caption.slice(0, 600) : undefined,
      views: num(item.videoPlayCount) ?? num(item.videoViewCount) ?? num(item.playsCount) ?? num(item.playCount),
      likes: num(item.likesCount) ?? num(item.likeCount),
      comments: num(item.commentsCount) ?? num(item.commentCount),
      durationSec: num(item.videoDuration),
      music: music ? [music.song_name ?? music.title, music.artist_name ?? music.artist].filter((x) => typeof x === "string" && x).join(" - ") || undefined : undefined,
      owner: typeof item.ownerUsername === "string" ? item.ownerUsername : undefined,
    },
  };
}

