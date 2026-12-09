-- R4: 実装期（プロジェクト・版・公開・ヒント相談・振り返り・終了日の延長）
--
-- Supabase の SQL Editor で1回流す。R3 の migration を流したあとに流す。
-- 既存のデータは消さない。既存のテーブルへの変更は次の4つだけ:
--   - profiles に development_started_at を足す（もう開発期の人は埋め戻す）
--   - phase_artifacts.phase と artifact_reviews.phase の check を作り直して retro を足す
--   - phase_artifacts の insert を列単位の権限にする（R3 の持ち越し）
--   - enter_development() を作り直す（development_started_at を入れる）
--
-- R1・R3 と同じく、新しいテーブルは anon / authenticated から revoke all してから、
-- 必要な権限だけを grant し直す。service_role は既定のまま（公開・相談ログの書き込みはサーバー側）。

-- ---------------------------------------------------------------------------
-- 既存のテーブルの変更
-- ---------------------------------------------------------------------------

-- 開発期に入った日時。「今日やること」の 1 日目に使う。
alter table public.profiles
  add column development_started_at timestamptz;

-- もう開発期の人は、最初の成果物の日時、なければ今の時刻で埋める。
update public.profiles p
set development_started_at = coalesce(
  (select min(a.created_at) from public.phase_artifacts a where a.user_id = p.id),
  now()
)
where p.phase = 'development'
  and p.development_started_at is null;

-- 振り返り（retro）を足す。R3 で列に付けた check の名前は Postgres の既定の名前。
alter table public.phase_artifacts
  drop constraint phase_artifacts_phase_check;
alter table public.phase_artifacts
  add constraint phase_artifacts_phase_check
  check (phase in ('plan', 'requirements', 'design', 'tasks', 'retro'));

alter table public.artifact_reviews
  drop constraint artifact_reviews_phase_check;
alter table public.artifact_reviews
  add constraint artifact_reviews_phase_check
  check (phase in ('plan', 'requirements', 'design', 'tasks', 'retro'));

-- ---------------------------------------------------------------------------
-- 新しいテーブル
-- ---------------------------------------------------------------------------

-- 学習者のプロジェクト。files は書きかけ（自動保存）。{ "パス": "中身", ... } の形。
-- public_id が null なら非公開。public_id と published_version_id はサーバー（service role）だけが書く。
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  app_no smallint not null default 1 check (app_no >= 1),
  name text not null default '' check (char_length(name) <= 100),
  files jsonb not null default '{}' check (jsonb_typeof(files) = 'object'),
  public_id text unique check (public_id ~ '^[A-Za-z0-9_-]{22}$'),
  published_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, app_no)
);

-- 「保存」したときのファイル一式（版）。保存のたびに1行増える（更新・削除はしない）。
create table public.project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  files jsonb not null check (jsonb_typeof(files) = 'object'),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  -- projects.published_version_id から (id, project_id) で参照するため
  unique (id, project_id)
);

create index project_versions_project_id_created_at_idx
  on public.project_versions (project_id, created_at);

-- 公開している版は、同じプロジェクトの版だけ。
alter table public.projects
  add constraint projects_published_version_fkey
  foreign key (published_version_id, id)
  references public.project_versions (id, project_id);

-- ヒント相談の会話。書くのはサーバー（service role）だけ。
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  kind text not null check (kind in ('hint')),
  created_at timestamptz not null default now()
);

create index ai_conversations_user_id_created_at_idx
  on public.ai_conversations (user_id, created_at);

-- 相談の1件ずつ。弾いた応答も rejected = true で残す（メンターが見られる）。
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (char_length(body) <= 20000),
  rejected boolean not null default false,
  model text,
  created_at timestamptz not null default now()
);

create index ai_messages_conversation_id_created_at_idx
  on public.ai_messages (conversation_id, created_at);
-- 1 日の回数を数えるため
create index ai_messages_user_id_created_at_idx
  on public.ai_messages (user_id, created_at);

-- 目標の終了日を延ばした履歴。書くのは extend_target_date() だけ。
create table public.target_date_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  old_date date,
  new_date date not null,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now()
);

create index target_date_changes_user_id_created_at_idx
  on public.target_date_changes (user_id, created_at);

-- ---------------------------------------------------------------------------
-- 関数
-- ---------------------------------------------------------------------------

-- R3 の enter_development() を作り直す。development_started_at は最初の1回だけ入れる。
-- create or replace なので、R3 で付けた実行権限はそのまま残る。
create or replace function public.enter_development()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set phase = 'development',
      development_started_at = coalesce(development_started_at, now())
  where id = (select auth.uid());
$$;

-- 自分の目標の終了日を延ばす。学習者は profiles.target_end_date を直接変えられないので、
-- この関数だけが入口になる（security definer）。
-- 受け付けるのは、今の終了日より後で、かつ日本時間の今日以降の日付だけ。履歴を1行残す。
create function public.extend_target_date(new_date date, reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  old date;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if new_date is null then
    raise exception 'new_date is required' using errcode = '22023';
  end if;

  select p.target_end_date into old
  from public.profiles p
  where p.id = uid
  for update;

  if not found then
    raise exception 'profile not found' using errcode = '22023';
  end if;
  if new_date < today then
    raise exception 'new_date must not be in the past' using errcode = '22023';
  end if;
  if old is not null and new_date <= old then
    raise exception 'new_date must be after the current target_end_date' using errcode = '22023';
  end if;

  insert into public.target_date_changes (user_id, old_date, new_date, reason)
  values (uid, old, new_date, coalesce(reason, ''));

  update public.profiles
  set target_end_date = new_date
  where id = uid;
end;
$$;

revoke execute on function public.extend_target_date(date, text) from public, anon;
grant execute on function public.extend_target_date(date, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------------------

-- R3 の持ち越し: phase_artifacts の insert は列単位（id・created_at を学習者が決められない）。
revoke insert on public.phase_artifacts from authenticated;
grant insert (user_id, app_no, phase, body) on public.phase_artifacts to authenticated;

revoke all on public.projects from anon, authenticated;
revoke all on public.project_versions from anon, authenticated;
revoke all on public.ai_conversations from anon, authenticated;
revoke all on public.ai_messages from anon, authenticated;
revoke all on public.target_date_changes from anon, authenticated;

-- projects: 自分の行を作って読み、書きかけを更新する。公開の列（public_id・published_version_id）と
-- 削除は service role だけ。
grant select on public.projects to authenticated;
grant insert (user_id, app_no, name, files) on public.projects to authenticated;
grant update (name, files, updated_at) on public.projects to authenticated;

-- project_versions: 自分のプロジェクトの版を作って読む（更新・削除はできない）。
grant select on public.project_versions to authenticated;
grant insert (project_id, user_id, files, note) on public.project_versions to authenticated;

-- ai_conversations / ai_messages: 読むだけ。書き込みは service role のみ（ログの偽造防止）。
grant select on public.ai_conversations to authenticated;
grant select on public.ai_messages to authenticated;

-- target_date_changes: 読むだけ。書き込みは extend_target_date() のみ。
grant select on public.target_date_changes to authenticated;

-- ---------------------------------------------------------------------------
-- 行レベルセキュリティ
-- ---------------------------------------------------------------------------

alter table public.projects enable row level security;
alter table public.project_versions enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.target_date_changes enable row level security;

-- projects
create policy "projects: 自分かメンターが読める" on public.projects
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "projects: 自分の行を作れる" on public.projects
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "projects: 自分の行を更新できる" on public.projects
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- project_versions
create policy "project_versions: 自分かメンターが読める" on public.project_versions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "project_versions: 自分のプロジェクトの版を作れる" on public.project_versions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.user_id = (select auth.uid())
    )
  );

-- ai_conversations / ai_messages（authenticated には select の権限しかない）
create policy "ai_conversations: 自分かメンターが読める" on public.ai_conversations
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "ai_messages: 自分かメンターが読める" on public.ai_messages
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

-- target_date_changes（authenticated には select の権限しかない）
create policy "target_date_changes: 自分かメンターが読める" on public.target_date_changes
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));
