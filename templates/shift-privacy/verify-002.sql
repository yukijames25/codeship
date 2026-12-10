-- 確かめの SQL（版2）。schema.sql か upgrade-002-requests.sql を流したあとに、Supabase の SQL Editor で流す。
-- 仮の店長・スタッフ2人・別の職場の人を作り、ログインした人になりかわって、
-- 守るべきことが守られているかを確かめる。合わなければ「確かめ NG: …」の例外で止まる。
-- 全部通れば、結果の表（Results）に「確かめ OK」と出る。最後に rollback するので、仮の行は何も残らない。
--
-- なりかわり: set local role authenticated と、request.jwt.claim.sub・request.jwt.claims の両方を入れる。
-- 下の uuid は、この確かめのためだけの仮の id（本物のアカウントとは関係ない）。
--   店長 M  … 00000000-0000-4000-8000-00000000f001
--   スタッフ S1（名前 A） … 00000000-0000-4000-8000-00000000f002
--   スタッフ S2（名前 B） … 00000000-0000-4000-8000-00000000f003
--   別の職場の店長 O … 00000000-0000-4000-8000-00000000f004

begin;

-- ========== 仮の行を作る（持ち主として。RLS は通らない） ==========
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f001'),
  ('00000000-0000-4000-8000-00000000f002'),
  ('00000000-0000-4000-8000-00000000f003'),
  ('00000000-0000-4000-8000-00000000f004');

insert into public.workspaces (id, salt, iterations, verifier) values
  ('00000000-0000-4000-8000-00000000e001', 'verify', 1000, 'verify'),
  ('00000000-0000-4000-8000-00000000e002', 'verify', 1000, 'verify');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000f001', 'manager'),
  ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000f002', 'member'),
  ('00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000f003', 'member'),
  ('00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-00000000f004', 'manager');

-- 名前 A・B は職場1、C は職場2。暗号文の代わりの仮の文字（"v1." で始まる）。
insert into public.staff (id, workspace_id, name_enc, key_version) values
  ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000e001', 'v1.verify-a', 1),
  ('00000000-0000-4000-8000-00000000d002', '00000000-0000-4000-8000-00000000e001', 'v1.verify-b', 1),
  ('00000000-0000-4000-8000-00000000d003', '00000000-0000-4000-8000-00000000e002', 'v1.verify-c', 1);

insert into public.staff_links (staff_id, workspace_id, user_id) values
  ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000f002'),
  ('00000000-0000-4000-8000-00000000d002', '00000000-0000-4000-8000-00000000e001', '00000000-0000-4000-8000-00000000f003');

-- 期間1: 3日前〜13日後、しめきりは5日後（受付中）。期間2: 20日後〜26日後、しめきりはきのう（しめきり後）。
insert into public.shift_periods (workspace_id, start_date, end_date, deadline)
select '00000000-0000-4000-8000-00000000e001'::uuid, private.today_jst() - 3, private.today_jst() + 13, private.today_jst() + 5
union all
select '00000000-0000-4000-8000-00000000e001', private.today_jst() + 20, private.today_jst() + 26, private.today_jst() - 1;

-- シフト: B のふつうの行（あした）、B の外された行（2日後）、A の外された行（3日後）、A の時間を変えられた行（4日後）
insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time, status, edited)
select '00000000-0000-4000-8000-00000000c001'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid,
       '00000000-0000-4000-8000-00000000d002'::uuid, private.today_jst() + 1, '09:00', '17:00', 'active', false
union all
select '00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000e001',
       '00000000-0000-4000-8000-00000000d002', private.today_jst() + 2, '09:00', '17:00', 'cut', false
union all
select '00000000-0000-4000-8000-00000000c003', '00000000-0000-4000-8000-00000000e001',
       '00000000-0000-4000-8000-00000000d001', private.today_jst() + 3, '09:00', '17:00', 'cut', false
union all
select '00000000-0000-4000-8000-00000000c004', '00000000-0000-4000-8000-00000000e001',
       '00000000-0000-4000-8000-00000000d001', private.today_jst() + 4, '10:00', '15:00', 'active', true;

-- ========== スタッフ S1（名前 A）になりかわる ==========
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000f002', true),
       set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-00000000f002", "role": "authenticated"}', true);

do $$
declare
  ws constant uuid := '00000000-0000-4000-8000-00000000e001';
  a constant uuid := '00000000-0000-4000-8000-00000000d001';
  b constant uuid := '00000000-0000-4000-8000-00000000d002';
  today date := private.today_jst();
  n int;
  me jsonb;
begin
  -- (0) なりかわりが効いているか: 自分の名前で、受付中の日に足せる
  me := public.get_me(ws);
  if me ->> 'staff_id' is distinct from a::text or me ->> 'role' is distinct from 'member' then
    raise exception '確かめ NG: (0) なりかわりが効いていません（get_me = %）', me;
  end if;
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values ('00000000-0000-4000-8000-00000000c010', ws, a, today + 6, '09:00', '17:00');
  exception when others then
    raise exception '確かめ NG: (0) スタッフが自分のシフトを足せません（%）', sqlerrm;
  end;

  -- (1) ほかの人の staff_id で足せない
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, b, today + 7, '09:00', '17:00');
    raise exception '確かめ NG: (1) ほかの人の名前でシフトを足せてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (2) しめきり後の期間に足せない
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today + 21, '09:00', '17:00');
    raise exception '確かめ NG: (2) しめきり後の期間に足せてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (3) 期間の外の日に足せない
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today + 15, '09:00', '17:00');
    raise exception '確かめ NG: (3) 受付の期間の外の日に足せてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (4) きのうの日付に足せない（きのうは期間1の中）
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today - 1, '09:00', '17:00');
    raise exception '確かめ NG: (4) 過ぎた日に足せてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (5) 外された日・時間を変えられた日に足せない
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today + 3, '18:00', '20:00');
    raise exception '確かめ NG: (5) 店長が外した日に足せてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today + 4, '18:00', '20:00');
    raise exception '確かめ NG: (5) 店長が時間を変えた日に足せてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (6) 店長が時間を変えた行を取り消せない
  delete from public.shifts where id = '00000000-0000-4000-8000-00000000c004';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (6) 店長が時間を変えた行を、スタッフが取り消せてしまう';
  end if;

  -- (7) ほかの人のシフトを消せない
  delete from public.shifts where id = '00000000-0000-4000-8000-00000000c001';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (7) ほかの人のシフトを消せてしまう';
  end if;

  -- (8) staff_links を読めない
  begin
    perform 1 from public.staff_links;
    raise exception '確かめ NG: (8) staff_links を読めてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (9) シフトを update できない（日付・時間を動かせない）
  update public.shifts set start_time = '10:00' where id = '00000000-0000-4000-8000-00000000c010';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (9) スタッフがシフトの時間を変えられてしまう';
  end if;
  update public.shifts set date = date + 1 where id = '00000000-0000-4000-8000-00000000c010';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (9) スタッフがシフトの日付を変えられてしまう';
  end if;

  -- (10) ほかの人の外された行が出ない（自分の外された行は出る）
  select count(*) into n from public.shifts where id = '00000000-0000-4000-8000-00000000c002';
  if n <> 0 then
    raise exception '確かめ NG: (10) ほかの人の外された行が見えてしまう';
  end if;
  select count(*) into n from public.shifts where id = '00000000-0000-4000-8000-00000000c003';
  if n <> 1 then
    raise exception '確かめ NG: (10) 自分の外された行が見えません';
  end if;

  -- (11) staff・shift_periods・required_weekdays・required_dates に書けない
  begin
    insert into public.staff (id, workspace_id, name_enc, key_version)
    values (gen_random_uuid(), ws, 'v1.verify-x', 1);
    raise exception '確かめ NG: (11) スタッフが staff に足せてしまう';
  exception when insufficient_privilege then null;
  end;
  update public.staff set name_enc = 'v1.verify-x' where id = b;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (11) スタッフが staff を書きかえられてしまう';
  end if;
  begin
    insert into public.shift_periods (workspace_id, start_date, end_date, deadline)
    values (ws, today + 40, today + 41, today + 40);
    raise exception '確かめ NG: (11) スタッフが受付の期間を作れてしまう';
  exception when insufficient_privilege then null;
  end;
  update public.shift_periods set deadline = today + 30 where workspace_id = ws;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception '確かめ NG: (11) スタッフがしめきりを変えられてしまう';
  end if;
  begin
    insert into public.required_weekdays (workspace_id, weekday, required) values (ws, 1, 3);
    raise exception '確かめ NG: (11) スタッフが曜日の人数を書けてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.required_dates (workspace_id, date, required) values (ws, today + 1, 3);
    raise exception '確かめ NG: (11) スタッフが日の人数を書けてしまう';
  exception when insufficient_privilege then null;
  end;

  -- (12) release_staff を呼べない
  begin
    perform public.release_staff(b);
    raise exception '確かめ NG: (12) スタッフが名前のひもづけを外せてしまう';
  exception when raise_exception then
    if sqlerrm <> 'これは店長だけができます' then
      raise;
    end if;
  end;

  -- (13) day_locked・day_rows を、ほかの人の id で呼んでも分からない（B の2日後は外されている）
  if private.day_locked(b, today + 2) is distinct from false then
    raise exception '確かめ NG: (13) ほかの人が外されたかが分かってしまう';
  end if;
  if private.day_rows(b, today + 2) is distinct from 99 then
    raise exception '確かめ NG: (13) ほかの人の行の数が分かってしまう';
  end if;

  -- (14) 09:15 のシフトを足せない
  begin
    insert into public.shifts (id, workspace_id, staff_id, date, start_time, end_time)
    values (gen_random_uuid(), ws, a, today + 8, '09:15', '17:00');
    raise exception '確かめ NG: (14) 30分きざみでない時間を足せてしまう';
  exception when check_violation then null;
  end;
end;
$$;

-- ========== 別の職場の店長 O になりかわる ==========
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000f004', true),
       set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-00000000f004", "role": "authenticated"}', true);

do $$
declare
  ws constant uuid := '00000000-0000-4000-8000-00000000e001';
  n int;
begin
  -- (15) 別の職場のアカウントからは何も見えない
  select (select count(*) from public.shifts where workspace_id = ws)
       + (select count(*) from public.staff where workspace_id = ws)
       + (select count(*) from public.shift_periods where workspace_id = ws)
       + (select count(*) from public.workspace_members where workspace_id = ws)
       + (select count(*) from public.workspaces where id = ws)
    into n;
  if n <> 0 then
    raise exception '確かめ NG: (15) 別の職場の行が % 行見えてしまう', n;
  end if;
  begin
    perform public.get_me(ws);
    raise exception '確かめ NG: (15) 別の職場の get_me が答えてしまう';
  exception when raise_exception then
    if sqlerrm like '確かめ NG%' then
      raise;
    end if;
  end;
  begin
    perform public.list_claims(ws);
    raise exception '確かめ NG: (15) 別の職場の list_claims が答えてしまう';
  exception when raise_exception then
    if sqlerrm like '確かめ NG%' then
      raise;
    end if;
  end;
end;
$$;

reset role;
do $$
begin
  raise notice '確かめ OK';
end;
$$;

rollback;

-- SQL Editor では notice が見落としやすいので、結果の表にも出す（ここまで来たら、全部通っている）。
select '確かめ OK' as result;
