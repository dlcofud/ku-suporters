/**
 * 요즘 릴스 "형식" 카드.
 *
 * 조회수가 잘 나오는 릴스는 내용보다 형식(첫 1초 훅, 컷 리듬, 자막 방식, 흐름)이 비슷하다.
 * 특정 영상을 베끼지 않고, 형식만 골라 사용자 경험·사진·영상을 끼워 넣는다.
 * 팀이 매주 손볼 수 있게 데이터로만 둔다 (코드 바꾸지 않고 항목 추가).
 */

import type { Scene, ShotType } from "../content/index.js";

export interface ReelFormat {
  id: string;
  name: string;
  /** 한 줄 설명: 어떤 릴스인지 */
  desc: string;
  /** 첫 장면 방식 */
  hook: string;
  /** 자막 방식 */
  textStyle: string;
  /** 전체 흐름 */
  structure: string;
  /** 컷 길이(초). 장면 수 = 컷 수 */
  cuts: number[];
  /** 컷마다 찍을 것 ({p} = 제품·주제) */
  beats: { shot: ShotType; what: string; text: string }[];
  /** 잘 맞는 경우 */
  fit: string;
  /** 화면 자막 예시 (첫 장면) */
  example: string;
}

export const REEL_FORMATS: ReelFormat[] = [
  {
    id: "pov",
    name: "POV 상황극",
    desc: "\"POV: ~할 때\" 자막으로 보는 사람을 그 상황에 넣는 형식",
    hook: "첫 장면에 'POV: …' 자막을 크게, 1인칭 시점으로 바로 시작",
    textStyle: "위쪽 가운데 큰 자막 한 줄, 반말",
    structure: "상황 제시 → 문제 → {p} 등장 → 달라진 순간 → 한 줄 마무리",
    cuts: [1.5, 2, 2, 2.5, 2],
    beats: [
      { shot: "pov_hands", what: "1인칭 시점으로 지금 상황 보여 주기", text: "POV: {p} 처음 써 볼 때" },
      { shot: "pov_hands", what: "곤란한 순간 (문제)", text: "평소엔 이랬는데" },
      { shot: "close_up", what: "{p}를 꺼내는 손", text: "이거 하나로" },
      { shot: "pov_hands", what: "{p}를 쓰는 장면", text: "갑자기 이렇게 됨" },
      { shot: "selfie", what: "표정 하나로 마무리", text: "다들 이거 앎?" },
    ],
    fit: "공감형 · 일상형 계정",
    example: "POV: 시험 기간 지하철에서 단어 외울 때",
  },
  {
    id: "list3",
    name: "○가지 리스트",
    desc: "\"○○할 때 꼭 챙기는 3가지\"처럼 번호를 매겨 저장을 부르는 형식",
    hook: "숫자가 들어간 제목 자막 + 세 가지를 한 화면에 살짝 보여 주기",
    textStyle: "번호 자막(1, 2, 3) 왼쪽 위, 항목은 짧은 명사",
    structure: "제목 → 1번 → 2번 → 3번 → 저장 부탁",
    cuts: [2, 3, 3, 3, 2],
    beats: [
      { shot: "wide", what: "세 가지를 책상 위에 펼쳐 놓기", text: "{p} 3가지 꿀팁" },
      { shot: "close_up", what: "첫 번째 항목 클로즈업", text: "1. 이거부터" },
      { shot: "pov_hands", what: "두 번째 항목을 쓰는 손", text: "2. 이건 필수" },
      { shot: "close_up", what: "세 번째 항목", text: "3. 의외로 이거" },
      { shot: "medium", what: "저장 버튼 가리키기", text: "필요할 때 보게 저장" },
    ],
    fit: "정보형 · 꿀팁형 계정",
    example: "자취생 아침 10분 3가지",
  },
  {
    id: "beforeafter",
    name: "전/후 비교",
    desc: "바뀌기 전과 후를 붙여 변화를 한눈에 보여 주는 형식",
    hook: "'전' 장면을 먼저 1~2초 보여 주고 바로 '후'로 넘기기 (같은 구도)",
    textStyle: "왼쪽 위 '전 / 후' 라벨, 가운데 한 줄 설명",
    structure: "전 → 바꾸는 과정 빠르게 → 후 → 비결 한 줄",
    cuts: [2, 1, 1, 3, 3],
    beats: [
      { shot: "wide", what: "바꾸기 전 모습 (같은 자리, 같은 각도)", text: "전" },
      { shot: "pov_hands", what: "{p}를 쓰는 과정 빠르게", text: "{p} 하나로" },
      { shot: "pov_hands", what: "마무리 손동작", text: "슥" },
      { shot: "wide", what: "바뀐 뒤 모습 (처음과 같은 구도)", text: "후" },
      { shot: "close_up", what: "{p} 클로즈업으로 마무리", text: "비결은 이거" },
    ],
    fit: "정리 · 뷰티 · 공간 · 공부 기록",
    example: "기숙사 책상 전 / 후",
  },
  {
    id: "dayinlife",
    name: "하루 몽타주",
    desc: "1초 안팎 짧은 컷을 빠르게 이어 붙여 하루를 보여 주는 형식",
    hook: "가장 예쁜 장면 하나를 먼저, 시간 자막과 함께",
    textStyle: "아래쪽 작은 시간 자막 (08:30처럼)",
    structure: "아침 → 이동 → 수업·활동 → {p} 쓰는 순간 → 저녁 마무리",
    cuts: [1, 1, 1.2, 1, 1.2, 1.5, 1.5, 2],
    beats: [
      { shot: "wide", what: "창밖·아침 햇빛", text: "08:30" },
      { shot: "pov_hands", what: "가방 챙기는 손", text: "등교 준비" },
      { shot: "wide", what: "이동하는 길", text: "09:10" },
      { shot: "medium", what: "강의실·도서관 자리", text: "수업" },
      { shot: "pov_hands", what: "{p}를 쓰는 순간", text: "오늘의 {p}" },
      { shot: "close_up", what: "점심·간식", text: "12:40" },
      { shot: "wide", what: "해 질 녘 풍경", text: "18:00" },
      { shot: "selfie", what: "하루 끝 한마디", text: "오늘도 끝" },
    ],
    fit: "브이로그 · 대학생 일상",
    example: "대학생 서포터즈의 하루",
  },
  {
    id: "textreel",
    name: "자막 릴스",
    desc: "화면은 거의 고정, 자막만 바뀌며 생각·꿀팁을 전하는 형식 (찍기 쉬움)",
    hook: "공감되는 첫 문장 자막을 크게, 화면은 분위기 컷 하나",
    textStyle: "가운데 큰 자막이 한 줄씩 바뀜, 짧은 반말",
    structure: "공감 문장 → 이유 → 해결 → 마무리 질문",
    cuts: [2.5, 2.5, 2.5, 2.5],
    beats: [
      { shot: "wide", what: "창가·책상 분위기 컷 (고정)", text: "이거 나만 그래?" },
      { shot: "wide", what: "같은 화면, 손만 살짝 등장", text: "알고 보니 이유가 있었음" },
      { shot: "close_up", what: "{p}가 살짝 보이게", text: "{p}로 해결" },
      { shot: "wide", what: "처음 화면으로 돌아오기", text: "너는 어떻게 해?" },
    ],
    fit: "얼굴 안 나오는 계정 · 생각 공유형",
    example: "시험 기간에 집중 안 되는 거 나만 그래?",
  },
  {
    id: "howto",
    name: "따라 하기 단계",
    desc: "단계마다 컷을 나눠 그대로 따라 할 수 있게 보여 주는 형식",
    hook: "완성 결과를 먼저 보여 주고 '이거 만드는 법'",
    textStyle: "왼쪽 위 'STEP 1' 같은 단계 자막",
    structure: "완성 → 준비물 → 단계 1·2·3 → 완성 다시",
    cuts: [2, 2, 2.5, 2.5, 2.5, 3],
    beats: [
      { shot: "close_up", what: "완성 결과 먼저", text: "이거 만드는 법" },
      { shot: "wide", what: "준비물을 위에서 내려다보기", text: "준비물" },
      { shot: "pov_hands", what: "첫 단계", text: "STEP 1" },
      { shot: "pov_hands", what: "두 번째 단계", text: "STEP 2" },
      { shot: "pov_hands", what: "{p}를 쓰는 마지막 단계", text: "STEP 3" },
      { shot: "close_up", what: "완성 클로즈업", text: "끝! 저장해 둬" },
    ],
    fit: "요리 · 꾸미기 · 공부법",
    example: "자취 10분 한 끼 만드는 법",
  },
  {
    id: "asmr",
    name: "소리 중심 (ASMR)",
    desc: "말 없이 소리와 손동작만으로 보여 주는 형식",
    hook: "가장 소리가 좋은 순간(포장 뜯기·딸깍)으로 바로 시작",
    textStyle: "자막 거의 없음, 마지막에 이름만",
    structure: "소리 → 손동작 → 클로즈업 → 완성",
    cuts: [2, 2, 2, 2, 2],
    beats: [
      { shot: "close_up", what: "{p} 여는 소리", text: "" },
      { shot: "pov_hands", what: "손으로 만지는 소리", text: "" },
      { shot: "close_up", what: "디테일 클로즈업", text: "" },
      { shot: "pov_hands", what: "쓰는 장면", text: "" },
      { shot: "close_up", what: "완성 · 이름 자막", text: "{p}" },
    ],
    fit: "제품 언박싱 · 문구 · 음식",
    example: "(자막 없이) 새 필통 언박싱 소리",
  },
  {
    id: "honest",
    name: "솔직 한 줄 평",
    desc: "장점과 아쉬운 점을 짧게 말하고 점수를 매기는 형식",
    hook: "'솔직히 말하면' + 점수를 가린 채로 시작",
    textStyle: "아래쪽 말자막 + 마지막에 큰 점수",
    structure: "궁금증 → 좋은 점 → 아쉬운 점 → 점수",
    cuts: [2, 3, 3, 2],
    beats: [
      { shot: "selfie", what: "{p}를 들고 한마디", text: "{p} 솔직 후기" },
      { shot: "pov_hands", what: "좋았던 점을 보여 주며", text: "좋은 점" },
      { shot: "close_up", what: "아쉬운 부분 클로즈업", text: "아쉬운 점" },
      { shot: "medium", what: "점수 공개", text: "내 점수는?" },
    ],
    fit: "후기형 · 서포터즈 제품 리뷰",
    example: "서포터즈로 받은 이어폰 솔직 후기",
  },
];

export function reelFormat(id: string | undefined): ReelFormat | undefined {
  return id ? REEL_FORMATS.find((f) => f.id === id) : undefined;
}

/** 형식 컷을 목표 길이에 맞춰 늘이거나 줄인다 (0.1초 단위, 최소 0.5초) */
export function formatCuts(f: ReelFormat, targetSec?: number): number[] {
  const sum = f.cuts.reduce((s, x) => s + x, 0);
  if (!targetSec || Math.abs(targetSec - sum) < 0.05) return [...f.cuts];
  const out = f.cuts.map((c) => Math.max(0.5, Math.round((c / sum) * targetSec * 10) / 10));
  const diff = Math.round((targetSec - out.reduce((s, x) => s + x, 0)) * 10) / 10;
  const i = out.indexOf(Math.max(...out));
  out[i] = Math.max(0.5, Math.round((out[i]! + diff) * 10) / 10);
  return out;
}

/** AI가 없을 때: 형식 카드 그대로 장면 목록을 만든다 */
export function scenesFromFormat(f: ReelFormat, product: string, targetSec?: number): Scene[] {
  const cuts = formatCuts(f, targetSec);
  const n = cuts.length;
  const fill = (s: string) => s.replaceAll("{p}", product || "이것");
  return f.beats.map((b, i) => ({
    index: i + 1,
    role: i === 0 ? "hook" : i === n - 1 ? "cta" : i === n - 2 ? "result" : i === 1 ? "context" : "demo",
    durationSec: cuts[i]!,
    shot: b.shot,
    what: fill(b.what),
    onScreenText: fill(b.text).slice(0, 24),
    tip: i === 0 ? f.hook : f.textStyle,
  }));
}
