-- 추적 링크: 프로필·스토리에 넣는 짧은 링크(/r/코드)와 클릭 기록
-- 클릭에는 시각·유입 경로(호스트)·기기 종류만 남긴다. IP·쿠키는 저장하지 않는다.
create table if not exists public.track_links (
  code text primary key,
  user_id uuid not null references public.app_users(id) on delete cascade,
  plan_item_id text,
  target text not null,
  label text,
  placement text not null default 'bio' check (placement in ('bio', 'story', 'other')),
  created_at timestamptz not null default now()
);
create index if not exists track_links_user on public.track_links (user_id, created_at desc);

create table if not exists public.track_clicks (
  id bigint generated always as identity primary key,
  code text not null references public.track_links(code) on delete cascade,
  at timestamptz not null default now(),
  referrer_host text,
  device text
);
create index if not exists track_clicks_code on public.track_clicks (code, at desc);

-- 서버의 secret 키로만 접근한다 (다른 테이블과 같은 방식)
alter table public.track_links enable row level security;
alter table public.track_clicks enable row level security;
