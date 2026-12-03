-- テスト専用: Supabase が本番で用意している auth スキーマ・ロール・既定の権限を PGlite で再現する。
-- 本番のマイグレーションには含めない（Supabase が提供する）。

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;

create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb
);

-- Supabase の auth.uid() と同じく、JWT の sub クレームを uuid で返す。
create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase の既定: public スキーマの新しいオブジェクトに anon / authenticated / service_role へ全権限。
-- マイグレーション側で学習者に不要な権限を revoke しない限り、ここで与えた権限が残る。
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
