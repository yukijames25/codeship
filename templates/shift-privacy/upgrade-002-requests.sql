-- シフト表の DB を、版1（名前を暗号化する形）から版2（シフト希望・受付の期間・必要な人数）へ上げる SQL。
-- メンターが Supabase の SQL Editor に全部貼って、1回流す。
--
-- 決まり:
--   ・新しく入れるなら schema.sql だけを流す（これは要らない）。もう入っているなら upgrade を番号の順に流す。
--   ・2回流しても安全（if not exists・or replace・drop … if exists のあとに作る）。
--   ・行を消さない・直さない。暗号文にも触らない。前のシフトは全部「ふつう」（active）になる。
--   ・1つのトランザクション。途中で止まれば、何も変わらない。
--   ・上げる日は、新しいアプリを公開するのと同じ日にする。その日に、店長の前で全員が自分の名前をえらぶ。
--
-- 上げたあと、動きが変わる所（職場に伝える）:
--   ・スタッフは、スタッフの追加と、ほかの人のシフトの追加ができなくなる。
--   ・名前を1回えらぶまで、自分のシフトも足せない。店長が受付の期間を作るまで、スタッフは何も入れられない。
--   ・時間は30分きざみ。24時までは、終了に 00:00（DB には 24:00 で入る）。

begin;

-- ========== 1. 先に調べる（合わない行があれば、何も変えずに止まる） ==========
do $$
declare
  n_duplicate int;
  n_format int;
  n_order int;
  msg text := '';
begin
  -- (a) 同じ (staff_id, date, start_time, end_time) の行
  select coalesce(sum(c), 0)::int into n_duplicate from (
    select count(*) as c from public.shifts
     group by staff_id, date, start_time, end_time
    having count(*) > 1
  ) d;
  -- (b) 形の合わない時間（空・30分きざみでない・終了でない 24:00 など）
  select count(*)::int into n_format from public.shifts
   where start_time is null or end_time is null
      or start_time !~ '^([01]\d|2[0-3]):(00|30)$'
      or end_time !~ '^(([01]\d|2[0-3]):(00|30)|24:00)$';
  -- (c) 開始が終了と同じか、あとの行
  select count(*)::int into n_order from public.shifts
   where start_time >= end_time;

  if n_duplicate > 0 then
    msg := msg || E'\n(a) 同じシフトが2回以上ある行: ' || n_duplicate || ' 行'
      || E'\n    見つける: select staff_id, date, start_time, end_time, count(*) from public.shifts'
      || ' group by staff_id, date, start_time, end_time having count(*) > 1;'
      || E'\n    直し方: 店長と決めて、同じ行を1つだけ残して消す。';
  end if;
  if n_format > 0 then
    msg := msg || E'\n(b) 形の合わない時間の行（空・30分きざみでない）: ' || n_format || ' 行'
      || E'\n    見つける: select id, staff_id, date, start_time, end_time from public.shifts'
      || ' where start_time !~ ''^([01]\d|2[0-3]):(00|30)$'''
      || ' or end_time !~ ''^(([01]\d|2[0-3]):(00|30)|24:00)$'';'
      || E'\n    直し方: 店長と決めて30分に合わせる（09:15 → 09:00 か 09:30）。終了の 23:59 は 24:00 にする。';
  end if;
  if n_order > 0 then
    msg := msg || E'\n(c) 終了が開始と同じか、前の行（日をまたぐ行など）: ' || n_order || ' 行'
      || E'\n    見つける: select id, staff_id, date, start_time, end_time from public.shifts'
      || ' where start_time >= end_time;'
      || E'\n    直し方: 0時で2行に分けるか、終了を 24:00 にする。';
  end if;
  if msg <> '' then
    raise exception '上げる前に直す行があります。何も変えていません。%', msg;
  end if;
end;
$$;

-- ========== 2. スキーマ・拡張・列・表 ==========
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
create schema if not exists private;

-- 【shifts】状態（active = ふつう、cut = 店長が外した）と、店長が時間を変えたか。
alter table public.shifts
  add column if not exists status text not null default 'active' check (status in ('active', 'cut'));
alter table public.shifts
  add column if not exists edited boolean not null default false;

-- 【staff_links】アカウントとスタッフ（名前）のひもづけ。本人が最初に1回、自分の名前をえらぶ。
-- ポリシーは1つも置かない。読み書きは claim_staff・release_staff と private の関数だけが行う。
create table if not exists public.staff_links (
  staff_id uuid primary key,
  workspace_id uuid not null,
  user_id uuid not null,
  foreign key (staff_id, workspace_id) references public.staff (id, workspace_id) on delete cascade,
  -- メンバーから外すと、ひもづけも消える
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade,
  -- 1つのアカウントは、1つの職場で名前を1つだけ
  constraint staff_links_one_per_user unique (workspace_id, user_id)
);

-- 【claim_blocks】店長に外されたアカウントが、同じ名前をえらび直せないようにする。
create table if not exists public.claim_blocks (
  staff_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null,
  primary key (staff_id, user_id),
  foreign key (staff_id, workspace_id) references public.staff (id, workspace_id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

-- 【shift_periods】受付の期間としめきり。スタッフが入れられるのは、しめきり前の期間の中の、今日以後の日だけ。
-- 期間を消しても、シフトは消えない（シフトは期間を参照しない。日付で期間を引く）。
create table if not exists public.shift_periods (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  deadline date not null
);

-- 【required_weekdays】曜日ごとの必要な人数（0 が日曜）。行が無い曜日は1人。
create table if not exists public.required_weekdays (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  required int not null check (required between 0 and 99),
  primary key (workspace_id, weekday)
);

-- 【required_dates】特定の日だけの必要な人数（曜日の数より優先）。
create table if not exists public.required_dates (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  date date not null,
  required int not null check (required between 0 and 99),
  primary key (workspace_id, date)
);

-- ========== 3. 決まり（検査・除外・索引） ==========
-- 時間は30分きざみ。終了だけ 24:00 を許す。開始 < 終了（"HH:MM" の文字のくらべで正しく働く）。
-- 時間の列に名前などの文字を書きこむ抜け道も、これでふさがる。
alter table public.shifts drop constraint if exists shifts_time_format;
alter table public.shifts add constraint shifts_time_format check (
  start_time ~ '^([01]\d|2[0-3]):(00|30)$'
  and end_time ~ '^(([01]\d|2[0-3]):(00|30)|24:00)$'
);
alter table public.shifts drop constraint if exists shifts_time_order;
alter table public.shifts add constraint shifts_time_order check (start_time < end_time);

-- 同じ行を何度も足せない（時間が重なるだけの行は許す）。
create unique index if not exists shifts_no_duplicate on public.shifts (staff_id, date, start_time, end_time);
create index if not exists shifts_by_day on public.shifts (workspace_id, date);

-- 期間は31日まで。しめきりと期間の前後は検査しない（どの日付でもよい）。
alter table public.shift_periods drop constraint if exists shift_periods_range;
alter table public.shift_periods add constraint shift_periods_range check (
  start_date <= end_date and end_date - start_date <= 30
);
-- 同じ職場で期間が重ならない。二人が同時に作っても守れる（btree_gist が要る）。
alter table public.shift_periods drop constraint if exists shift_periods_no_overlap;
alter table public.shift_periods add constraint shift_periods_no_overlap exclude using gist (
  workspace_id with =,
  daterange(start_date, end_date, '[]') with &&
);

-- ========== 4. 関数とトリガー（schema.sql と同じ中身） ==========
-- ========== 助けの関数（ポリシー専用。private スキーマ） ==========
-- private は API に出ないので /rpc から呼べない。念のため、どれも中で呼んだ人を確かめる
-- （スキーマが API に出されても、他人のことが漏れないように）。

-- 日本の今日。日付としめきりは、サーバーの時計（日本時間）が決める。
create or replace function private.today_jst() returns date
language sql security definer set search_path = '' stable as $$
  select (now() at time zone 'Asia/Tokyo')::date;
$$;

-- 自分がその職場でえらんだ名前（staff の id）。えらんでいなければ null。
-- ひもづけの入口はここ1つ（承認を足すときも、ここだけ変える）。
create or replace function private.my_staff_id(p_workspace uuid) returns uuid
language plpgsql security definer set search_path = '' stable as $$
declare
  v_staff uuid;
begin
  if auth.uid() is null or not public.is_member(p_workspace) then
    return null;
  end if;
  select l.staff_id into v_staff
    from public.staff_links l
   where l.workspace_id = p_workspace and l.user_id = auth.uid();
  return v_staff;
end;
$$;

-- その日に、スタッフが入れられるか。
-- 今日以後で、その日をふくむ期間があり、その期間のしめきりが過ぎていないとき true。
create or replace function private.entry_open(p_workspace uuid, p_date date) returns boolean
language plpgsql security definer set search_path = '' stable as $$
declare
  v_today date := private.today_jst();
begin
  if auth.uid() is null or not public.is_member(p_workspace) then
    return false;
  end if;
  if p_date is null or p_date < v_today then
    return false;
  end if;
  return exists (
    select 1 from public.shift_periods p
     where p.workspace_id = p_workspace
       and p.start_date <= p_date and p_date <= p.end_date
       and v_today <= p.deadline
  );
end;
$$;

-- その人のその日に、店長が手を入れた行（外した・時間を変えた）があるか。
-- 呼んだ人が、その職場の店長か、その名前の本人のときだけ本当の答えを返す。ほかは false。
create or replace function private.day_locked(p_staff uuid, p_date date) returns boolean
language plpgsql security definer set search_path = '' stable as $$
declare
  v_workspace uuid;
begin
  if auth.uid() is null then
    return false;
  end if;
  select s.workspace_id into v_workspace from public.staff s where s.id = p_staff;
  if v_workspace is null then
    return false;
  end if;
  if not public.is_manager(v_workspace)
     and coalesce(p_staff = private.my_staff_id(v_workspace), false) = false then
    return false;
  end if;
  return exists (
    select 1 from public.shifts x
     where x.staff_id = p_staff and x.date = p_date
       and (x.status = 'cut' or x.edited)
  );
end;
$$;

-- その人のその日の行の数（外した行もふくむ）。確かめは day_locked と同じ。ほかは 99。
create or replace function private.day_rows(p_staff uuid, p_date date) returns int
language plpgsql security definer set search_path = '' stable as $$
declare
  v_workspace uuid;
begin
  if auth.uid() is null then
    return 99;
  end if;
  select s.workspace_id into v_workspace from public.staff s where s.id = p_staff;
  if v_workspace is null then
    return 99;
  end if;
  if not public.is_manager(v_workspace)
     and coalesce(p_staff = private.my_staff_id(v_workspace), false) = false then
    return 99;
  end if;
  return (
    select count(*)::int from public.shifts x
     where x.staff_id = p_staff and x.date = p_date
  );
end;
$$;

-- シフトの行を足す・取り消すことができるか。
-- 店長はいつでもできる。スタッフは、自分の名前の・ふつうの（外されていない・時間を変えられていない）行を、
-- 受付の期間のしめきり前に、今日以後の日だけ。
create or replace function private.can_change_shift(
  p_workspace uuid,
  p_staff uuid,
  p_date date,
  p_status text,
  p_edited boolean
) returns boolean
language plpgsql security definer set search_path = '' stable as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_manager(p_workspace) then
    return true;
  end if;
  return coalesce(
    public.is_member(p_workspace)
    and p_staff = private.my_staff_id(p_workspace)
    and p_status = 'active'
    and p_edited = false
    and private.entry_open(p_workspace, p_date),
    false
  );
end;
$$;

-- ========== トリガー: シフトの更新 ==========
-- 日付・人・職場は動かせない（店長でも）。時間が変わったら edited を立てる。edited は false に戻らない。
create or replace function private.shifts_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id is distinct from old.id
     or new.workspace_id is distinct from old.workspace_id
     or new.staff_id is distinct from old.staff_id
     or new.date is distinct from old.date then
    raise exception 'シフトの日付と人は変えられません。取り消してから入れ直してください';
  end if;
  if new.start_time is distinct from old.start_time
     or new.end_time is distinct from old.end_time then
    new.edited := true;
  end if;
  new.edited := old.edited or new.edited;
  return new;
end;
$$;
drop trigger if exists shifts_guard on public.shifts;
create trigger shifts_guard
  before update on public.shifts
  for each row execute function private.shifts_guard();

-- ========== RPC（アプリが呼ぶ） ==========

-- 自分の役と、えらんだ名前と、DB の版。メンバーでなければ例外。
create or replace function public.get_me(p_workspace uuid) returns jsonb
language plpgsql security definer set search_path = '' stable as $$
declare
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'ログインしてください';
  end if;
  select m.role into v_role
    from public.workspace_members m
   where m.workspace_id = p_workspace and m.user_id = auth.uid();
  if v_role is null then
    raise exception 'この職場のメンバーではありません';
  end if;
  return jsonb_build_object(
    'role', v_role,
    'staff_id', private.my_staff_id(p_workspace),
    'schema_version', 2
  );
end;
$$;

-- もうえらばれた名前の一覧。アカウント id は返さない（自分のものかどうかだけ）。
create or replace function public.list_claims(p_workspace uuid)
returns table (staff_id uuid, mine boolean)
language plpgsql security definer set search_path = '' stable as $$
begin
  if auth.uid() is null then
    raise exception 'ログインしてください';
  end if;
  if not public.is_member(p_workspace) then
    raise exception 'この職場のメンバーではありません';
  end if;
  return query
    select l.staff_id, l.user_id = auth.uid()
      from public.staff_links l
     where l.workspace_id = p_workspace;
end;
$$;

-- 自分の名前をえらぶ。職場は引数でなく staff の行から引く。
-- 名前が無い・その職場のメンバーでない・外されたことがある、はどれも同じ文で断る
-- （id があるかを外から調べられないように）。
create or replace function public.claim_staff(p_staff uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace uuid;
  v_constraint text;
begin
  if auth.uid() is null then
    raise exception 'ログインしてください';
  end if;
  select s.workspace_id into v_workspace from public.staff s where s.id = p_staff for update;
  if v_workspace is null
     or not public.is_member(v_workspace)
     or exists (
       select 1 from public.claim_blocks b
        where b.staff_id = p_staff and b.user_id = auth.uid()
     ) then
    raise exception 'その名前は、えらべません。店長に聞いてください';
  end if;
  if exists (select 1 from public.staff_links l where l.staff_id = p_staff) then
    raise exception 'その名前は、ほかの人がえらんでいます';
  end if;
  if exists (
    select 1 from public.staff_links l
     where l.workspace_id = v_workspace and l.user_id = auth.uid()
  ) then
    raise exception 'もう自分の名前をえらんでいます';
  end if;
  begin
    insert into public.staff_links (staff_id, workspace_id, user_id)
    values (p_staff, v_workspace, auth.uid());
  exception when unique_violation then
    -- 同時にえらんだとき。シフトの「同じシフトが、もう入っています」と取りちがえないように言いかえる
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'staff_links_one_per_user' then
      raise exception 'もう自分の名前をえらんでいます';
    end if;
    raise exception 'その名前は、ほかの人がえらんでいます';
  end;
end;
$$;

-- 店長が、名前のひもづけを外す。外されたアカウントは、同じ名前をえらび直せない。シフトは消えない。
create or replace function public.release_staff(p_staff uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace uuid;
  v_user uuid;
begin
  if auth.uid() is null then
    raise exception 'ログインしてください';
  end if;
  select s.workspace_id into v_workspace from public.staff s where s.id = p_staff for update;
  if v_workspace is null or not public.is_manager(v_workspace) then
    raise exception 'これは店長だけができます';
  end if;
  select l.user_id into v_user from public.staff_links l where l.staff_id = p_staff;
  if v_user is null then
    raise exception 'その名前は、まだえらばれていません';
  end if;
  delete from public.staff_links l where l.staff_id = p_staff;
  insert into public.claim_blocks (staff_id, workspace_id, user_id)
  values (p_staff, v_workspace, v_user)
  on conflict do nothing;
end;
$$;

-- ========== 5. ポリシーを全部落として作り直す ==========
-- ポリシーは OR で効くので、古いものが1つ残ると新しい決まりが黙って無効になる。
-- だから名前に関係なく、この9つの表のポリシーを pg_policies から全部落とす。
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
     where schemaname = 'public'
       and tablename in (
         'workspaces', 'workspace_members', 'staff', 'shifts',
         'staff_links', 'claim_blocks',
         'shift_periods', 'required_weekdays', 'required_dates'
       )
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end;
$$;

-- ========== RLS ==========
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.staff enable row level security;
alter table public.shifts enable row level security;
alter table public.staff_links enable row level security;
alter table public.claim_blocks enable row level security;
alter table public.shift_periods enable row level security;
alter table public.required_weekdays enable row level security;
alter table public.required_dates enable row level security;

-- 【workspaces】
-- 自分が入っている職場の行だけ読める。
create policy workspaces_select on public.workspaces
  for select using (public.is_member(id));
-- insert / update のポリシーは置かない。職場をつくるのは create_workspace、
-- 合言葉の変更は rotate_workspace だけが行う（直接の更新を許すと鍵の番号が狂う）。
-- 職場の削除は manager だけ。
create policy workspaces_delete on public.workspaces
  for delete using (public.is_manager(id));

-- 【workspace_members】
-- 自分の行と、店長ならその職場の全員の行が読める（スタッフに、ほかの人のアカウント id を見せない）。
create policy members_select on public.workspace_members
  for select using (user_id = auth.uid() or public.is_manager(workspace_id));
-- メンバーを足せるのは manager だけ。最初の manager は create_workspace が入れる。
create policy members_insert on public.workspace_members
  for insert with check (public.is_manager(workspace_id));
-- 役割の変更も manager だけ。
create policy members_update on public.workspace_members
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
-- 外すのも manager だけ。人が辞めたときに使う（あわせて合言葉も変える）。
create policy members_delete on public.workspace_members
  for delete using (public.is_manager(workspace_id));

-- 【staff】
-- 読むのはメンバー。足す・変える・消すのは店長だけ。
create policy staff_select on public.staff
  for select using (public.is_member(workspace_id));
create policy staff_insert on public.staff
  for insert with check (public.is_manager(workspace_id));
create policy staff_update on public.staff
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
create policy staff_delete on public.staff
  for delete using (public.is_manager(workspace_id));

-- 【shifts】
-- メンバーが読めるのは、ふつうの行と自分の行。店長は全部。ほかの人が外されたことは読めない。
create policy shifts_select on public.shifts
  for select using (
    public.is_member(workspace_id)
    and (
      status = 'active'
      or public.is_manager(workspace_id)
      or staff_id = private.my_staff_id(workspace_id)
    )
  );
-- 足すとき: 足せる行で、（店長か、店長が手を入れていない日）で、その人のその日が4つ未満。
create policy shifts_insert on public.shifts
  for insert with check (
    private.can_change_shift(workspace_id, staff_id, date, status, edited)
    and (public.is_manager(workspace_id) or not private.day_locked(staff_id, date))
    and private.day_rows(staff_id, date) < 4
  );
-- 変える（外す・戻す・時間を変える）のは店長だけ。日付と人は shifts_guard が動かさせない。
create policy shifts_update on public.shifts
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
-- 取り消す（消す）: 店長、または本人がしめきり前に（店長が時間を変えた行は取り消せない）。
create policy shifts_delete on public.shifts
  for delete using (private.can_change_shift(workspace_id, staff_id, date, status, edited));

-- 【staff_links・claim_blocks】ポリシーは置かない（関数だけが読み書きする）。

-- 【shift_periods・required_weekdays・required_dates】読むのはメンバー。書くのは店長だけ。
create policy shift_periods_select on public.shift_periods
  for select using (public.is_member(workspace_id));
create policy shift_periods_insert on public.shift_periods
  for insert with check (public.is_manager(workspace_id));
create policy shift_periods_update on public.shift_periods
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
create policy shift_periods_delete on public.shift_periods
  for delete using (public.is_manager(workspace_id));

create policy required_weekdays_select on public.required_weekdays
  for select using (public.is_member(workspace_id));
create policy required_weekdays_insert on public.required_weekdays
  for insert with check (public.is_manager(workspace_id));
create policy required_weekdays_update on public.required_weekdays
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
create policy required_weekdays_delete on public.required_weekdays
  for delete using (public.is_manager(workspace_id));

create policy required_dates_select on public.required_dates
  for select using (public.is_member(workspace_id));
create policy required_dates_insert on public.required_dates
  for insert with check (public.is_manager(workspace_id));
create policy required_dates_update on public.required_dates
  for update using (public.is_manager(workspace_id)) with check (public.is_manager(workspace_id));
create policy required_dates_delete on public.required_dates
  for delete using (public.is_manager(workspace_id));

-- ========== 6. 権限 ==========
-- ========== 権限（Supabase の既定にたよらず、はっきり書く） ==========
-- 表: ログインしていない人（anon）には何も許さない。ログインした人も、行の読み書き4つだけ
-- （truncate などは RLS を通らないので与えない）。どの行を触れるかは上のポリシーが決める。
revoke all on table
  public.workspaces, public.workspace_members, public.staff, public.shifts,
  public.staff_links, public.claim_blocks,
  public.shift_periods, public.required_weekdays, public.required_dates
  from public, anon, authenticated;
grant select, insert, update, delete on table
  public.workspaces, public.workspace_members, public.staff, public.shifts,
  public.shift_periods, public.required_weekdays, public.required_dates
  to authenticated;
-- staff_links・claim_blocks は、だれにも grant しない（関数だけが読み書きする）。

-- private スキーマ: ポリシーの中から呼ぶので、ログインした人に usage と実行権だけ。
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on function private.today_jst() from public, anon;
revoke all on function private.my_staff_id(uuid) from public, anon;
revoke all on function private.entry_open(uuid, date) from public, anon;
revoke all on function private.day_locked(uuid, date) from public, anon;
revoke all on function private.day_rows(uuid, date) from public, anon;
revoke all on function private.can_change_shift(uuid, uuid, date, text, boolean) from public, anon;
grant execute on function private.today_jst() to authenticated;
grant execute on function private.my_staff_id(uuid) to authenticated;
grant execute on function private.entry_open(uuid, date) to authenticated;
grant execute on function private.day_locked(uuid, date) to authenticated;
grant execute on function private.day_rows(uuid, date) to authenticated;
grant execute on function private.can_change_shift(uuid, uuid, date, text, boolean) to authenticated;
-- トリガーの関数は、だれも直接呼ばない。
revoke all on function private.shifts_guard() from public, anon, authenticated;

-- RPC: ログインした人だけが呼べる。
revoke all on function public.get_me(uuid) from public, anon;
revoke all on function public.list_claims(uuid) from public, anon;
revoke all on function public.claim_staff(uuid) from public, anon;
revoke all on function public.release_staff(uuid) from public, anon;
grant execute on function public.get_me(uuid) to authenticated;
grant execute on function public.list_claims(uuid) to authenticated;
grant execute on function public.claim_staff(uuid) to authenticated;
grant execute on function public.release_staff(uuid) to authenticated;

-- ========== 7. 最後に自分で確かめる（ちがえば、全部取り消す） ==========
do $$
declare
  expected jsonb := jsonb_build_object(
    'workspaces', jsonb_build_array('workspaces_delete', 'workspaces_select'),
    'workspace_members', jsonb_build_array('members_delete', 'members_insert', 'members_select', 'members_update'),
    'staff', jsonb_build_array('staff_delete', 'staff_insert', 'staff_select', 'staff_update'),
    'shifts', jsonb_build_array('shifts_delete', 'shifts_insert', 'shifts_select', 'shifts_update'),
    'staff_links', jsonb_build_array(),
    'claim_blocks', jsonb_build_array(),
    'shift_periods', jsonb_build_array('shift_periods_delete', 'shift_periods_insert', 'shift_periods_select', 'shift_periods_update'),
    'required_weekdays', jsonb_build_array('required_weekdays_delete', 'required_weekdays_insert', 'required_weekdays_select', 'required_weekdays_update'),
    'required_dates', jsonb_build_array('required_dates_delete', 'required_dates_insert', 'required_dates_select', 'required_dates_update')
  );
  t text;
  actual jsonb;
  rls boolean;
  n_unclaimed int;
begin
  for t in select jsonb_object_keys(expected) loop
    select coalesce(jsonb_agg(policyname order by policyname), '[]'::jsonb) into actual
      from pg_policies where schemaname = 'public' and tablename = t;
    if actual <> (expected -> t) then
      raise exception '上げたあとのポリシーが合いません（%）: %。何も変えていません', t, actual;
    end if;
    select c.relrowsecurity into rls from pg_class c
     where c.oid = to_regclass('public.' || t);
    if rls is distinct from true then
      raise exception '% の RLS が有効になっていません。何も変えていません', t;
    end if;
  end loop;

  select count(*)::int into n_unclaimed from public.staff s
   where not exists (select 1 from public.staff_links l where l.staff_id = s.id);
  raise notice '上げ終わりました（版2）。まだ名前をえらんでいない人: % 人', n_unclaimed;
end;
$$;

commit;

-- SQL Editor では notice が見落としやすいので、結果の表にも同じ文を出す（ここまで来たら、上げ終わっている）。
select '上げ終わりました（版2）。まだ名前をえらんでいない人: ' || count(*) || ' 人' as result
  from public.staff s
 where not exists (select 1 from public.staff_links l where l.staff_id = s.id);
