-- R1: テーブル・行レベルセキュリティ・トリガー
--
-- Supabase の SQL Editor でそのまま流せる SQL。auth スキーマ・auth.uid()・ロール
-- （anon / authenticated / service_role）は Supabase が用意するので、ここでは作らない。
--
-- Supabase は public の新しいテーブルに anon / authenticated / service_role へ
-- 全権限（truncate を含む）を既定で与える。そのため各テーブルで anon と authenticated の
-- 権限をいったん revoke all し、必要な権限だけを grant し直す。service_role は既定のまま
-- （bypassrls で全権限。採点結果の書き込みと招待はサーバー側の service role が行う）。

-- ---------------------------------------------------------------------------
-- テーブル
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'learner' check (role in ('learner', 'mentor')),
  purpose text not null default 'other' check (purpose in ('job_hunting', 'other')),
  start_date date,
  target_end_date date,
  phase text not null default 'basics' check (phase in ('basics', 'development')),
  created_at timestamptz not null default now()
);

create table public.drafts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  assignment_id text not null,
  html text,
  css text,
  js text,
  reflection text,
  updated_at timestamptz not null default now(),
  primary key (user_id, assignment_id)
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  assignment_id text not null,
  content_version text not null,
  html text,
  css text,
  js text,
  reflection text,
  run_result jsonb not null,
  judgments jsonb not null,
  score int not null,
  max_score int not null,
  status text not null check (status in ('graded', 'partial')),
  created_at timestamptz not null default now()
);

create index submissions_user_id_created_at_idx on public.submissions (user_id, created_at);

create table public.stumbles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  occurred_on date not null,
  title text not null,
  what_happened text not null default '',
  what_tried text not null default '',
  external_ai text not null default '',
  resolution text not null default '',
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index stumbles_user_id_idx on public.stumbles (user_id);

-- ---------------------------------------------------------------------------
-- 関数
-- ---------------------------------------------------------------------------

-- ログイン中のユーザーがメンターか。security definer なので profiles の RLS を通らずに読む
-- （ポリシーから呼んでも再帰しない）。
create function public.is_mentor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'mentor'
  );
$$;

revoke execute on function public.is_mentor() from public, anon;
grant execute on function public.is_mentor() to authenticated, service_role;

-- auth.users に行が入ったら profiles を作る（表示名は招待時の user_metadata.display_name）。
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;

-- トリガー以外から呼ばせない（トリガーの実行には execute 権限は不要）。
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 権限（列・テーブル単位）
-- ---------------------------------------------------------------------------

revoke all on public.profiles from anon, authenticated;
revoke all on public.drafts from anon, authenticated;
revoke all on public.submissions from anon, authenticated;
revoke all on public.stumbles from anon, authenticated;

-- profiles: 読むだけ。変えられるのは表示名だけ（role・purpose・日付・phase は学習者が変えられない）。
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- drafts / stumbles: 自分の行を読み書きする（どの行かは RLS で絞る）。
grant select, insert, update, delete on public.drafts to authenticated;
grant select, insert, update, delete on public.stumbles to authenticated;

-- submissions: 読むだけ。書き込みは service role のみ（点数の偽造防止）。
grant select on public.submissions to authenticated;

-- ---------------------------------------------------------------------------
-- 行レベルセキュリティ
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.drafts enable row level security;
alter table public.submissions enable row level security;
alter table public.stumbles enable row level security;

-- profiles
create policy "profiles: 自分かメンターが読める" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_mentor()));

create policy "profiles: 自分の行を更新できる" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- drafts
create policy "drafts: 自分かメンターが読める" on public.drafts
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "drafts: 自分の行を作れる" on public.drafts
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "drafts: 自分の行を更新できる" on public.drafts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "drafts: 自分の行を削除できる" on public.drafts
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- submissions（authenticated には select の権限しかない）
create policy "submissions: 自分かメンターが読める" on public.submissions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

-- stumbles
create policy "stumbles: 自分かメンターが読める" on public.stumbles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_mentor()));

create policy "stumbles: 自分の行を作れる" on public.stumbles
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "stumbles: 自分の行を更新できる" on public.stumbles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "stumbles: 自分の行を削除できる" on public.stumbles
  for delete to authenticated
  using (user_id = (select auth.uid()));
