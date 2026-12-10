-- 確かめの SQL（版3の権限）。schema.sql か upgrade-003-function-grants.sql を流したあとに、Supabase の SQL Editor で流す。
-- 読むだけ。行も権限も変えない。何も残らない。
-- 関数 is_member・is_manager を、ログインしていない人（anon）が呼べず、ログインした人（authenticated）が呼べるかを見る。
-- 合わなければ「確かめ NG: …」の例外で止まる。全部合えば、結果の表（Results）に4行が出る（can_call が anon は false、authenticated は true）。

do $$
declare
  f text;
begin
  foreach f in array array['public.is_member(uuid)', 'public.is_manager(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then
      raise exception '確かめ NG: ログインしていない人（anon）が % を呼べます。upgrade-003-function-grants.sql を流してください', f;
    end if;
    if not has_function_privilege('authenticated', f, 'execute') then
      raise exception '確かめ NG: ログインした人（authenticated）が % を呼べません。upgrade-003-function-grants.sql を流してください', f;
    end if;
  end loop;
end;
$$;

-- ここまで来たら、全部合っている。
select p.fn, r.role, has_function_privilege(r.role, 'public.' || p.fn || '(uuid)', 'execute') as can_call
  from (values ('is_member'), ('is_manager')) as p(fn)
 cross join (values ('anon'), ('authenticated')) as r(role)
 order by p.fn, r.role;
