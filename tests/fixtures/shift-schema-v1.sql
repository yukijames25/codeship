-- シフト表（名前を暗号化する形）の Supabase 用の案。
-- 案です。まだどこにも流していません。流す前に Yuki が読んで確かめてください。
-- 名前は name_enc に暗号文だけが入ります。合言葉と鍵は DB に来ません。

-- ========== 表 ==========
create table workspaces (
  id uuid primary key default gen_random_uuid(),
  salt text not null,
  iterations int not null check (iterations between 1000 and 10000000),
  -- 合言葉を変えるたびに1ずつ増える。古い鍵で書かれた行を見分けるための番号
  key_version int not null default 1,
  verifier text not null,
  created_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('manager', 'member')),
  primary key (workspace_id, user_id)
);

create table staff (
  id uuid primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  -- 暗号文は必ず "v1." で始まる。平文の名前をうっかり入れても弾く
  name_enc text not null check (name_enc like 'v1.%'),
  -- この名前を暗号化した鍵の番号。職場の key_version と同じでないと入れられない
  key_version int not null,
  -- shifts から「職場ごと」参照するために必要
  unique (id, workspace_id)
);

create table shifts (
  id uuid primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  staff_id uuid not null,
  date date not null,
  start_time text not null,
  end_time text not null,
  -- 別の職場のスタッフを指せないように、職場もいっしょに参照する
  foreign key (staff_id, workspace_id) references staff (id, workspace_id) on delete cascade
);

-- ========== 助けの関数 ==========
-- 関数はすべて search_path を空にして、public. などの名前をつけて書く（なりすまし防止）。

-- 自分が入っている職場か。RLS の中から workspace_members を読むと
-- 自分自身のポリシーを呼んで止まらなくなるので、security definer で読む。
create function public.is_member(p_workspace uuid) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = auth.uid()
  );
$$;

-- 自分がその職場の manager か。
create function public.is_manager(p_workspace uuid) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = auth.uid() and role = 'manager'
  );
$$;

-- ========== RLS ==========
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table staff enable row level security;
alter table shifts enable row level security;

-- 【workspaces】
-- 自分が入っている職場の行だけ読める。
create policy workspaces_select on workspaces
  for select using (public.is_member(id));
-- insert / update のポリシーは置かない。職場をつくるのは create_workspace、
-- 合言葉の変更は rotate_workspace だけが行う（直接の更新を許すと鍵の番号が狂う）。
-- 職場の削除は manager だけ。
create policy workspaces_delete on workspaces
  for delete using (public.is_manager(id));

-- 【workspace_members】
-- 同じ職場の人の一覧は、メンバーなら読める。
create policy members_select on workspace_members
  for select using (public.is_member(workspace_id));
-- メンバーを足せるのは manager だけ。自分で自分を足すことはできない
-- （manager でない人は is_manager が false になるため）。
-- 最初の manager は create_workspace が入れる。service role は RLS を通らない。
create policy members_insert on workspace_members
  for insert with check (public.is_manager(workspace_id));
-- 役割の変更も manager だけ。
create policy members_update on workspace_members
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
-- 外すのも manager だけ。人が辞めたときに使う（あわせて合言葉も変える）。
create policy members_delete on workspace_members
  for delete using (public.is_manager(workspace_id));

-- 【staff】
-- 自分の職場のスタッフだけ、読み書きできる。
create policy staff_select on staff
  for select using (public.is_member(workspace_id));
-- 自分の職場にだけ足せる。
create policy staff_insert on staff
  for insert with check (public.is_member(workspace_id));
-- 自分の職場の中でだけ更新できる。別の職場へ動かすことはできない。
create policy staff_update on staff
  for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
-- 自分の職場の行だけ消せる。
create policy staff_delete on staff
  for delete using (public.is_member(workspace_id));

-- 【shifts】
-- 自分の職場のシフトだけ、読み書きできる。
create policy shifts_select on shifts
  for select using (public.is_member(workspace_id));
-- 自分の職場にだけ足せる。
create policy shifts_insert on shifts
  for insert with check (public.is_member(workspace_id));
-- 自分の職場の中でだけ更新できる。
create policy shifts_update on shifts
  for update using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
-- 自分の職場の行だけ消せる。
create policy shifts_delete on shifts
  for delete using (public.is_member(workspace_id));

-- ========== トリガー ==========
-- 古い鍵で暗号化した行を入れさせない。
-- 合言葉の変更のあと、古い鍵を持ったままの人が足した行は、だれにも読めなくなってしまう。
-- 職場の行を for share で読むので、rotate_workspace の最中は終わるまで待たされる。
create function public.check_staff_key_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v int;
begin
  select key_version into v from public.workspaces where id = new.workspace_id for share;
  if v is null or new.key_version <> v then
    raise exception '鍵の番号が古いです。読みこみ直してから、もう一度やってください';
  end if;
  return new;
end;
$$;
create trigger staff_key_version
  before insert or update on staff
  for each row execute function public.check_staff_key_version();

-- 職場から manager がいなくなるのを防ぐ（最後の manager の削除・格下げを断る）。
-- 職場ごと消えるときは、職場の行がもう無いので通る。
create function public.keep_a_manager() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'manager'
     and (tg_op = 'DELETE' or new.role <> 'manager' or new.workspace_id <> old.workspace_id)
     and exists (select 1 from public.workspaces where id = old.workspace_id)
     and not exists (
       select 1 from public.workspace_members
       where workspace_id = old.workspace_id and role = 'manager' and user_id <> old.user_id
     ) then
    raise exception '職場には manager が最低 1 人必要です';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger members_keep_a_manager
  before update or delete on workspace_members
  for each row execute function public.keep_a_manager();

-- ========== 職場をつくる ==========
-- 職場の行と、呼んだ人の manager の行を、1つのトランザクションでいっしょに入れる。
-- （直接 insert すると、まだメンバーでないので RLS に断られる）
create function public.create_workspace(p_salt text, p_iterations int, p_verifier text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'ログインしてください';
  end if;
  insert into public.workspaces (salt, iterations, verifier)
  values (p_salt, p_iterations, p_verifier)
  returning id into new_id;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new_id, auth.uid(), 'manager');
  return new_id;
end;
$$;

-- ========== 合言葉の変更 ==========
-- workspaces と staff を、1つのトランザクションで置きかえる。
-- security definer なので、最初に「呼んだ人がこの職場の manager か」を自分で確かめる。
-- 消すことはしない。次のどれかなら、何も変えずに断る（呼ぶ側は読みこみ直してやり直す）。
--   ・p_key_version が、いまの職場の key_version とちがう（だれかが先に変えた）
--   ・p_staff の id の集まりが、いまのスタッフの id の集まりとちがう（読んだあとに増減した）
create function public.rotate_workspace(
  p_workspace uuid,
  p_salt text,
  p_iterations int,
  p_verifier text,
  p_key_version int,
  p_staff jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v int;
  n int;
  updated int;
begin
  if auth.uid() is null or not exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = auth.uid() and role = 'manager'
  ) then
    raise exception 'この職場の manager だけが合言葉を変えられます';
  end if;
  if p_staff is null or jsonb_typeof(p_staff) <> 'array' then
    raise exception 'p_staff は配列で渡してください';
  end if;

  -- 職場の行をロックする。足そうとしている人は、終わるまで待たされる。
  select key_version into v from public.workspaces where id = p_workspace for update;
  if v is null or v <> p_key_version then
    raise exception '鍵の番号がちがいます。読みこみ直してから、もう一度やってください';
  end if;

  -- スタッフの行もロックしてから、id の集まりを比べる。
  perform 1 from public.staff where workspace_id = p_workspace for update;
  select count(*) into n from jsonb_array_elements(p_staff);
  if n <> (select count(distinct e ->> 'id') from jsonb_array_elements(p_staff) e)
     or exists (
       select id from public.staff where workspace_id = p_workspace
       except
       select (e ->> 'id')::uuid from jsonb_array_elements(p_staff) e
     )
     or exists (
       select (e ->> 'id')::uuid from jsonb_array_elements(p_staff) e
       except
       select id from public.staff where workspace_id = p_workspace
     ) then
    raise exception 'スタッフの顔ぶれが変わっています。読みこみ直してから、もう一度やってください';
  end if;

  update public.workspaces
     set salt = p_salt, iterations = p_iterations, verifier = p_verifier,
         key_version = p_key_version + 1
   where id = p_workspace;

  update public.staff s
     set name_enc = e ->> 'name_enc', key_version = p_key_version + 1
    from jsonb_array_elements(p_staff) e
   where s.id = (e ->> 'id')::uuid and s.workspace_id = p_workspace;
  get diagnostics updated = row_count;
  if updated <> n then
    raise exception 'スタッフの更新数が合いません';
  end if;

  -- manager の行はここでは触らない。念のため、いなくなっていないか確かめる。
  if not exists (
    select 1 from public.workspace_members where workspace_id = p_workspace and role = 'manager'
  ) then
    raise exception '職場には manager が最低 1 人必要です';
  end if;
end;
$$;

-- ログインした人だけが呼べる。Supabase は anon にも自動で権限を付けるので、anon も外す。
revoke all on function public.create_workspace(text, int, text) from public, anon;
revoke all on function public.rotate_workspace(uuid, text, int, text, int, jsonb) from public, anon;
grant execute on function public.create_workspace(text, int, text) to authenticated;
grant execute on function public.rotate_workspace(uuid, text, int, text, int, jsonb) to authenticated;
