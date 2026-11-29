-- 요즘 릴스 형식 라이브러리 (팀이 화면 녹화로 올린 릴스 → AI 라벨 → 검수)
-- 영상은 분석 후 바로 지운다. 남기는 것: 원본 링크, 컷 길이, 형식 설명(우리 말), AI 라벨, 검수 상태
create table if not exists public.reel_formats (
  id text primary key,
  status text not null check (status in ('pending', 'approved', 'needs-human', 'rejected')),
  source_url text,
  created_by uuid references public.app_users(id) on delete set null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reel_formats_status on public.reel_formats (status, created_at desc);
-- 서버의 secret 키로만 접근한다 (다른 테이블과 같은 방식)
alter table public.reel_formats enable row level security;
