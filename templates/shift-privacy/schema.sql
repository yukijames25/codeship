-- シフト表（名前を暗号化する形）の Supabase 用の案。
-- 案です。まだどこにも流していません。流す前に Yuki が読んで確かめてください。
-- 名前は name_enc に暗号文だけが入ります。合言葉と鍵は DB に来ません。

-- ========== 表 ==========
create table workspaces (
  id uuid primary key default gen_random_uuid(),
  salt text not null,
  iterations int not null check (iterations > 0),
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
  name_enc text not null check (name_enc like 'v1.%')
);

create table shifts (
  id uuid primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  staff_id uuid not null references staff (id) on delete cascade,
  date date not null,
  start_time text not null,
  end_time text not null
);

-- ========== 助けの関数 ==========
-- 自分が入っている職場か。RLS の中から workspace_members を読むと
-- 自分自身のポリシーを呼んで止まらなくなるので、security definer で読む。
create function is_member(p_workspace uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = p_workspace and user_id = auth.uid()
  );
$$;

-- 自分がその職場の manager か。
create function is_manager(p_workspace uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from workspace_members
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
  for select using (is_member(id));
-- ログインしている人なら、新しい職場を1つ作れる（作った人は下のトリガーで manager になる）。
create policy workspaces_insert on workspaces
  for insert to authenticated with check (true);
-- 職場の設定の更新は manager だけ。
create policy workspaces_update on workspaces
  for update using (is_manager(id)) with check (is_manager(id));
-- 職場の削除は manager だけ。
create policy workspaces_delete on workspaces
  for delete using (is_manager(id));

-- 職場を作った人を、その職場の manager にする。
-- これが「自分で自分を member に足せない」ことの唯一の例外（作った直後の1回だけ）。
create function add_creator_as_manager() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into workspace_members (workspace_id, user_id, role)
  values (new.id, auth.uid(), 'manager');
  return new;
end;
$$;
create trigger workspaces_creator_manager
  after insert on workspaces
  for each row when (auth.uid() is not null)
  execute function add_creator_as_manager();

-- 【workspace_members】
-- 同じ職場の人の一覧は、メンバーなら読める。
create policy members_select on workspace_members
  for select using (is_member(workspace_id));
-- メンバーを足せるのは manager だけ。自分で自分を足すことはできない
-- （manager でない人は is_manager が false になるため）。
-- service role は RLS を通らないので、Yuki が SQL エディタから足すこともできる。
create policy members_insert on workspace_members
  for insert with check (is_manager(workspace_id));
-- 役割の変更も manager だけ。
create policy members_update on workspace_members
  for update using (is_manager(workspace_id)) with check (is_manager(workspace_id));
-- 外すのも manager だけ。人が辞めたときに使う（あわせて合言葉も変える）。
create policy members_delete on workspace_members
  for delete using (is_manager(workspace_id));

-- 【staff】
-- 自分の職場のスタッフだけ、読み書きできる。
create policy staff_select on staff
  for select using (is_member(workspace_id));
-- 自分の職場にだけ足せる。
create policy staff_insert on staff
  for insert with check (is_member(workspace_id));
-- 自分の職場の中でだけ更新できる。別の職場へ動かすことはできない。
create policy staff_update on staff
  for update using (is_member(workspace_id)) with check (is_member(workspace_id));
-- 自分の職場の行だけ消せる。
create policy staff_delete on staff
  for delete using (is_member(workspace_id));

-- 【shifts】
-- 自分の職場のシフトだけ、読み書きできる。
create policy shifts_select on shifts
  for select using (is_member(workspace_id));
-- 自分の職場にだけ足せる。
create policy shifts_insert on shifts
  for insert with check (is_member(workspace_id));
-- 自分の職場の中でだけ更新できる。
create policy shifts_update on shifts
  for update using (is_member(workspace_id)) with check (is_member(workspace_id));
-- 自分の職場の行だけ消せる。
create policy shifts_delete on shifts
  for delete using (is_member(workspace_id));

-- ========== 合言葉の変更 ==========
-- workspaces と staff を、1つのトランザクションで置きかえる。
-- 関数の中は途中で失敗すると全部なかったことになる。
-- security definer なので、最初に「呼んだ人がこの職場の manager か」を自分で確かめる。
create function rotate_workspace(
  p_workspace uuid,
  p_salt text,
  p_iterations int,
  p_verifier text,
  p_staff jsonb
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (
    select 1 from workspace_members
    where workspace_id = p_workspace and user_id = auth.uid() and role = 'manager'
  ) then
    raise exception 'この職場の manager だけが合言葉を変えられます';
  end if;

  update workspaces
     set salt = p_salt, iterations = p_iterations, verifier = p_verifier
   where id = p_workspace;

  -- p_staff に含まれない行は消えるので、呼ぶ側は全員分を渡す。
  -- shifts は staff に on delete cascade で付くため、全員を渡さないとシフトも消える。
  delete from staff
   where workspace_id = p_workspace
     and id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_staff) e);

  insert into staff (id, workspace_id, name_enc)
  select (e ->> 'id')::uuid, p_workspace, e ->> 'name_enc'
    from jsonb_array_elements(p_staff) e
  on conflict (id) do update
     set name_enc = excluded.name_enc
   where staff.workspace_id = p_workspace;
end;
$$;

-- anon（ログインしていない人）には呼ばせない。
revoke all on function rotate_workspace(uuid, text, int, text, jsonb) from public;
grant execute on function rotate_workspace(uuid, text, int, text, jsonb) to authenticated;
