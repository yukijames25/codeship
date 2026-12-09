-- R3: 開発期（企画・要件定義・設計・タスク分解）の成果物と AI レビュー
--
-- Supabase の SQL Editor で1回流す。追加だけなので R2 までのデータは変わらない
-- （既存のテーブルには触らない。R1 の is_mentor() を使う）。
--
-- R1 と同じく、新しいテーブルは anon / authenticated から revoke all してから、
-- 必要な権限だけを grant し直す。service_role は既定のまま（レビューの書き込みはサーバー側）。

-- ---------------------------------------------------------------------------
-- テーブル
-- ---------------------------------------------------------------------------

-- 学習者が保存した成果物。保存のたびに1行増える（更新・削除はしない）。
create table public.phase_artifacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  app_no smallint not null default 1 check (app_no >= 1),
  phase text not null check (phase in ('plan', 'requirements', 'design', 'tasks')),
  body text not null check (char_length(body) <= 50000),
  created_at timestamptz not null default now()
);

create index phase_artifacts_user_app_phase_created_idx
  on public.phase_artifacts (user_id, app_no, phase, created_at);

-- AI レビューの結果。unavailable（AI が使えなかった）のときは result を入れない。
create table public.artifact_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  app_no smallint not null default 1 check (app_no >= 1),
  artifact_id uuid not null references public.phase_artifacts (id) on delete cascade,
  phase text not null check (phase in ('plan', 'requirements', 'design', 'tasks')),
  status text not null check (status in ('ok', 'unavailable')),
  result jsonb,
  model text not null default '',
  created_at timestamptz not null default now()
);

create index artifact_reviews_user_id_created_at_idx
  on public.artifact_reviews (user_id, created_at);

-- ---------------------------------------------------------------------------
-- 関数
-- ---------------------------------------------------------------------------

-- 自分の phase を development にする。学習者は profiles.phase を直接変えられないので、
-- この関数だけが入口になる（security definer）。
create function public.enter_development()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set phase = 'development'
  where id = (select auth.uid());
$$;

revoke execute on function public.enter_development() from public, anon;
grant execute on function public.enter_development() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------------------

revoke all on public.phase_artifacts from anon, authenticated;
revoke all on public.artifact_reviews from anon, authenticated;

-- phase_artifacts: 自分の行を作って読む（更新・削除はできない）。
grant select, insert on public.phase_artifacts to authenticated;

-- artifact_reviews: 読むだけ。書き込みは service role のみ（レビュー結果の偽造防止）。
grant select on public.artifact_reviews to authenticated;

-- ---------------------------------------------------------------------------
-- 行レベルセキュリティ
-- ---------------------------------------------------------------------------

alter table public.phase_artifacts enable row level security;
alter table public.artifact_reviews enable row level security;

create policy "phase_artifacts: 自分かメンターが読める" on public.phase_artifacts
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "phase_artifacts: 自分の行を作れる" on public.phase_artifacts
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "artifact_reviews: 自分かメンターが読める" on public.artifact_reviews
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));
