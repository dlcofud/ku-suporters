"use client";

import { scheduleFeedAction } from "@/lib/actions";
import { SubmitButton } from "./Pending";
import { FirstCommentFields } from "./FirstCommentFields";

/** 카드뉴스·사진 게시물 예약 (캡션은 위에서 고친 값을 그대로 쓴다) */
export function FeedSchedule({ planItemId, caption, onCaption, defaultAt, demo, count }: { planItemId: string; caption: string; onCaption: (v: string) => void; defaultAt: string; demo: boolean; count: number }) {
  return (
    <form action={scheduleFeedAction} className="card">
      <input type="hidden" name="planItemId" value={planItemId} />
      <h2>예약 게시 · {count > 1 ? `${count}장 여러 장 게시물` : "사진 한 장"}</h2>
      <label>캡션 <span className="small muted">— 첫 줄에 사람들이 검색할 만한 문장을 넣으면 검색에도 걸려요 · {[...caption].length}/2200자</span>
        <textarea name="caption" value={caption} onChange={(e) => onCaption(e.target.value)} maxLength={2200} style={{ minHeight: 150 }} />
      </label>
      <label>게시 시각 (한국 시간)<input type="datetime-local" name="publishAt" defaultValue={defaultAt} required /></label>
      <FirstCommentFields connected={!demo} />
      {demo && <div className="note small">인스타 계정을 연결하지 않아 <b>데모 게시</b>로 동작해요. 실제 게시는 SNS → 계정 관리에서 연결해 주세요.</div>}
      <SubmitButton pendingText="예약하는 중…">예약하기</SubmitButton>
    </form>
  );
}
