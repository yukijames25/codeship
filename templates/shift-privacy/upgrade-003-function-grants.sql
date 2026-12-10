-- シフト表の DB で、関数 is_member・is_manager を「ログインした人だけが呼べる」ようにする SQL（版3の権限）。
-- upgrade-002-requests.sql を流したあとの DB に、メンターが Supabase の SQL Editor に全部貼って、1回流す。
--
-- なぜ: この2つの関数は、ポリシーの中で「職場の人か」「店長か」を調べるためのもの。
--   今は、ログインしていない人（anon）も /rpc から呼べてしまう。答えは true / false だけだが、
--   職場の id を当てずっぽうで試せる形は、閉じておく。
--
-- 決まり:
--   ・新しく入れるなら schema.sql だけを流す（これは要らない。schema.sql にはもう入っている）。
--   ・2回流しても安全（revoke・grant は、何回流しても同じになる）。
--   ・行に触らない。関数の中身も変えない。変えるのは「だれが呼べるか」だけ。
--   ・1つのトランザクション。途中で止まれば、何も変わらない。
--   ・アプリの公開と同じ日でなくてよい。流す前も後も、アプリは同じに動く
--     （ポリシーから呼ぶのはログインした人か、関数の持ち主なので、呼ぶ権利は残る）。

begin;

-- ========== 1. 先に調べる（版2になっていなければ、何も変えずに止まる） ==========
do $$
begin
  if to_regclass('public.shift_periods') is null then
    raise exception '先に upgrade-002 を流してください（受付の期間の表 shift_periods がありません）。何も変えていません';
  end if;
  if to_regprocedure('public.is_member(uuid)') is null or to_regprocedure('public.is_manager(uuid)') is null then
    raise exception '関数 is_member・is_manager が見つかりません。schema.sql を流した DB か確かめてください。何も変えていません';
  end if;
end;
$$;

-- ========== 2. 呼べる人をしめる ==========
revoke all on function public.is_member(uuid), public.is_manager(uuid) from public, anon;
grant execute on function public.is_member(uuid), public.is_manager(uuid) to authenticated;

-- ========== 3. 自分で確かめる（合わなければ、何も変えずに止まる） ==========
do $$
declare
  f text;
begin
  foreach f in array array['public.is_member(uuid)', 'public.is_manager(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then
      raise exception '上げたあとも、ログインしていない人（anon）が % を呼べます。何も変えていません', f;
    end if;
    if not has_function_privilege('authenticated', f, 'execute') then
      raise exception '上げたあと、ログインした人（authenticated）が % を呼べません。何も変えていません', f;
    end if;
  end loop;
  raise notice '上げ終わりました（版3の権限）';
end;
$$;

commit;

-- SQL Editor では notice が見落としやすいので、結果の表にも同じ文を出す（ここまで来たら、上げ終わっている）。
select '上げ終わりました（版3の権限）' as result;
