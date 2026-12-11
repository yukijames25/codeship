-- メンターの二段階認証（MFA）: DB の二重の守り。
--
-- is_mentor() が「メンターで、しかも二段階認証まで済んでいる（JWT の aal が aal2）」ときだけ
-- true を返すようにする。is_mentor() を使うすべてのメンター用ポリシー（profiles・submissions・
-- development・r4・ヒント・error_logs）が、この1つの変更で aal2 を求めるようになる。
-- ポリシーと grant は変えない（create or replace なので、今の権限はそのまま残る）。
--
-- aal1 のメンター（パスワードだけでログインした状態）でも、自分の profiles の行は
-- id = auth.uid() で読める。他人の行は見えない（空になる）。学習者は今までと何も変わらない。
--
-- このファイルを流す前も、アプリは動く（アプリ側の確認だけで守る）。何回流しても安全。
--
-- ■ 流す順番
--   1. アプリをデプロイする。
--   2. Yuki さんがメンターでログインし、スマホの認証アプリを登録する（できれば2つめも）。
--   3. このファイルを Supabase の SQL Editor で流す。
--   （順番を逆にすると、登録が済むまでメンター画面で学習者の行が見えなくなる）
--
-- ■ 戻す SQL（src/config/mfa.ts の方針を off / optional に戻すとき）
--   r1（20261203000000_r1_core.sql）と同じ本文で、もう一度 create or replace する。
--   下の行の先頭の「-- 」をとって、SQL Editor で流す。
--
--   create or replace function public.is_mentor()
--   returns boolean
--   language sql
--   stable
--   security definer
--   set search_path = ''
--   as $$
--     select exists (
--       select 1
--       from public.profiles
--       where id = (select auth.uid())
--         and role = 'mentor'
--     );
--   $$;

create or replace function public.is_mentor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.profiles
                 where id = (select auth.uid()) and role = 'mentor');
$$;
