-- シフト表（名前を暗号化する形）の Supabase 用の SQL。版2（シフト希望・受付の期間・必要な人数）。
-- 名前は name_enc に暗号文だけが入ります。合言葉と鍵は DB に来ません。
-- 平文で入るのは、日付・時間・数・状態・ひもづけだけです（自由な文字の列は置きません）。
--
-- 決まり:
--   ・新しく入れるなら、この schema.sql だけを流す（いつも最後の形に書き直してある）。
--   ・もう入っている DB は、upgrade-NNN-*.sql を番号の順に流して上げる（版1 → 版2 は upgrade-002-requests.sql）。
--   ・どの upgrade も、2回流しても安全。データを消さない・直さない。合わない行があれば、何も変えずに止まる。
--   ・流したあとは verify-002.sql で確かめる（最後に rollback するので、何も残らない）。
--   ・関数は schema.sql と upgrade で同じ名前・同じ中身にする。

-- ========== スキーマと拡張 ==========
-- extensions は Supabase にはもうある（ここでは何もしない）。期間の重なりの除外に btree_gist を使う。
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
-- ポリシー専用の助けの関数を置く所。API に出ないので /rpc から呼べない。
create schema if not exists private;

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
  -- "HH:MM"。30分きざみ（下の shifts_time_format）。終了だけ "24:00" もある
  start_time text not null,
  end_time text not null,
  -- 別の職場のスタッフを指せないように、職場もいっしょに参照する
  foreign key (staff_id, workspace_id) references staff (id, workspace_id) on delete cascade,
  -- active = ふつう、cut = 店長が外した（行は消さない。本人には「店長が外しました」と出る）
  status text not null default 'active' check (status in ('active', 'cut')),
  -- 店長が時間を変えたら true。false に戻ることはない（トリガー shifts_guard）
  edited boolean not null default false
);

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

-- ========== 決まり（検査・除外・索引） ==========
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
-- ポリシーの中で使う関数も、ログインした人だけが呼べる（ログインしていない人に /rpc から試させない）。
revoke all on function public.is_member(uuid), public.is_manager(uuid) from public, anon;
grant execute on function public.is_member(uuid), public.is_manager(uuid) to authenticated;
