-- R4b: 弾いた応答（rejected = true）を学習者から読めなくする
--
-- R4 の migration（20261210000000_r4_implementation.sql）を流したあとに、Supabase の SQL Editor で流す。
-- 何回流しても同じ結果になる（ポリシーがあれば消してから作り直す）。データは変えない。
-- ポリシー名は Postgres の上限（63 バイト）に収まる長さにしている。
--
-- R4 の「ai_messages: 自分かメンターが読める」は rejected を見ていなかったので、
-- 学習者が Supabase の API を直接呼ぶと、弾いた応答（コードだらけの答え）を読めてしまった。
-- 学習者は自分の rejected = false の行だけ、メンターは今までどおり全部読める。

begin;

drop policy if exists "ai_messages: 自分かメンターが読める" on public.ai_messages;
drop policy if exists "ai_messages: 自分の弾いていない行かメンター" on public.ai_messages;

create policy "ai_messages: 自分の弾いていない行かメンター" on public.ai_messages
  for select to authenticated
  using (
    (user_id = (select auth.uid()) and rejected = false)
    or (select public.is_mentor())
  );

commit;
