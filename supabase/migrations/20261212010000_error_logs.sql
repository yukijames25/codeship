-- エラーの記録（error_logs）: 保存・AI・提出などがサーバーで失敗した理由を残し、メンターがあとから調べられるようにする
--
-- R4b（20261211000000_r4b_hide_rejected_hints.sql）までを流したあとに、Supabase の SQL Editor で流す。
-- 何回流しても同じ結果になる（if not exists／ポリシーは消してから作り直す）。既存のテーブルとデータは変えない。
-- 流す前でもアプリは動く（記録を書けないときは何もせずに進み、メンターの画面ではこの欄を出さない）。
--
-- 書くのはサーバー（service role）だけ。学習者・未ログインは読めず、書けない。メンターは読める。
-- detail には理由（AI の失敗の種類や DB のエラーコードと文）だけを入れ、学習者のコード・質問・キーは入れない。
-- 古い行は自動では消さない。docs/setup.md の手順で、ときどき手で消す。

begin;

create table if not exists public.error_logs (
  id uuid primary key default gen_random_uuid(),
  -- 学習者を消したら記録も消える。ログイン前の失敗などは null
  user_id uuid references public.profiles (id) on delete cascade,
  kind text not null
    check (kind in ('hint', 'review', 'artifact_save', 'project_save', 'project_publish', 'submission')),
  detail text not null check (char_length(detail) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists error_logs_user_created_idx
  on public.error_logs (user_id, created_at desc);

-- R1・R3・R4 と同じく revoke all してから必要な権限だけを grant し直す（service role も読む・書く・消すだけ）
revoke all on public.error_logs from anon, authenticated, service_role;
grant select on public.error_logs to authenticated;
grant select, insert, delete on public.error_logs to service_role;

alter table public.error_logs enable row level security;

drop policy if exists "error_logs: メンターだけが読める" on public.error_logs;
create policy "error_logs: メンターだけが読める" on public.error_logs
  for select to authenticated
  using ((select public.is_mentor()));

-- insert / update / delete のポリシーは作らない（service role だけが書ける）

commit;
