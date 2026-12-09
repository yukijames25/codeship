// テスト用の偽の supabase-js（ブラウザでも Node でも動く ESM。import なし）。本物の通信はしない。
// templates/shift-privacy/schema.sql（版2）の決まりをまねる: 表・列・検査・一意・除外・トリガー・RLS のポリシー・RPC。
// 文とエラーの code は SQL と同じにする（SQL を変えたら、ここも同じ変更で直す）。
// ただし本物の SQL の証明にはならない。本物は tests/db（PGlite）と、手順書の確かめの SQL で見る。
//
// Browser test double for @supabase/supabase-js v2 (the parts the codeship shift app uses).
// State lives in localStorage "fake-supabase:db"; the login session in "fake-supabase:session".
// Without a browser (Node / Vitest) both live in memory.

const DB_KEY = "fake-supabase:db";
const SESSION_KEY = "fake-supabase:session";
const MANAGER_ID = "00000000-0000-4000-8000-00000000a001";
const STAFF_ID = "00000000-0000-4000-8000-00000000b002";
const STAFF2_ID = "00000000-0000-4000-8000-00000000b003";
const OUTSIDER_ID = "00000000-0000-4000-8000-00000000c004";
const PASSWORD = "test-pass-1234";
const USERS = [
  { id: MANAGER_ID, email: "manager@example.test", password: PASSWORD },
  { id: STAFF_ID, email: "staff@example.test", password: PASSWORD },
  { id: STAFF2_ID, email: "staff2@example.test", password: PASSWORD },
  { id: OUTSIDER_ID, email: "outsider@example.test", password: PASSWORD },
];
/** PostgREST の既定の上限（1回に返す行の数）。 */
const MAX_ROWS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const START_RE = /^([01]\d|2[0-3]):(00|30)$/;
const END_RE = /^(([01]\d|2[0-3]):(00|30)|24:00)$/;

const memory = new Map();
const hasLocalStorage = () => typeof window !== "undefined" && typeof window.localStorage !== "undefined";
const store = {
  get(k) { if (hasLocalStorage()) { try { return localStorage.getItem(k); } catch { /* fall through */ } } return memory.get(k) ?? null; },
  set(k, v) { if (hasLocalStorage()) { try { localStorage.setItem(k, v); return; } catch { /* fall through */ } } memory.set(k, v); },
  del(k) { if (hasLocalStorage()) { try { localStorage.removeItem(k); } catch { /* ignore */ } } memory.delete(k); },
};

// ---------- 表の形 ----------
// cols: 列。pk: 主キー。notNull: not null の列。ints / dates / bools: 型を確かめる列。noGrant: authenticated に grant が無い。
const SCHEMA = {
  workspaces: { cols: ["id", "salt", "iterations", "key_version", "verifier", "created_at"], pk: ["id"],
    notNull: ["id", "salt", "iterations", "key_version", "verifier"], ints: ["iterations", "key_version"] },
  workspace_members: { cols: ["workspace_id", "user_id", "role"], pk: ["workspace_id", "user_id"],
    notNull: ["workspace_id", "user_id", "role"] },
  staff: { cols: ["id", "workspace_id", "name_enc", "key_version"], pk: ["id"],
    notNull: ["id", "workspace_id", "name_enc", "key_version"], ints: ["key_version"] },
  shifts: { cols: ["id", "workspace_id", "staff_id", "date", "start_time", "end_time", "status", "edited"], pk: ["id"],
    notNull: ["id", "workspace_id", "staff_id", "date", "start_time", "end_time", "status", "edited"],
    dates: ["date"], bools: ["edited"] },
  staff_links: { cols: ["staff_id", "workspace_id", "user_id"], pk: ["staff_id"], notNull: ["staff_id", "workspace_id", "user_id"], noGrant: true },
  claim_blocks: { cols: ["staff_id", "workspace_id", "user_id"], pk: ["staff_id", "user_id"], notNull: ["staff_id", "workspace_id", "user_id"], noGrant: true },
  shift_periods: { cols: ["id", "workspace_id", "start_date", "end_date", "deadline"], pk: ["id"],
    notNull: ["id", "workspace_id", "start_date", "end_date", "deadline"], dates: ["start_date", "end_date", "deadline"] },
  required_weekdays: { cols: ["workspace_id", "weekday", "required"], pk: ["workspace_id", "weekday"],
    notNull: ["workspace_id", "weekday", "required"], ints: ["weekday", "required"] },
  required_dates: { cols: ["workspace_id", "date", "required"], pk: ["workspace_id", "date"],
    notNull: ["workspace_id", "date", "required"], ints: ["required"], dates: ["date"] },
};
const TABLES = Object.keys(SCHEMA);

function initialDb() {
  const db = { users: USERS.map((u) => ({ ...u })), clock: 0, now: null };
  for (const t of TABLES) db[t] = [];
  return db;
}
/** 前の形（版1のテストが残したもの）でも読めるように、足りない表・利用者・列の既定を足す。 */
function normalize(db) {
  if (!Array.isArray(db.users)) db.users = [];
  for (const u of USERS) if (!db.users.some((x) => x.id === u.id)) db.users.push({ ...u });
  for (const t of TABLES) if (!Array.isArray(db[t])) db[t] = [];
  for (const s of db.shifts) { if (s.status == null) s.status = "active"; if (s.edited == null) s.edited = false; }
  if (typeof db.clock !== "number") db.clock = 0;
  if (db.now === undefined) db.now = null;
  return db;
}
function loadDb() {
  const raw = store.get(DB_KEY);
  if (raw) { try { return normalize(JSON.parse(raw)); } catch { /* fall through */ } }
  const db = initialDb();
  saveDb(db);
  return db;
}
function saveDb(db) { store.set(DB_KEY, JSON.stringify(db)); }
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID()
  : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)));

function currentUserId() {
  const raw = store.get(SESSION_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw).user.id; } catch { return null; }
}

function userObject(u) {
  return { id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
    email_confirmed_at: "2024-01-01T00:00:00Z", app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {}, identities: [], created_at: "2024-01-01T00:00:00Z", updated_at: "2024-01-01T00:00:00Z" };
}
function makeSession(u) {
  const now = Math.floor(Date.now() / 1000);
  return { access_token: "fake-access-" + uuid(), token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    refresh_token: "fake-refresh-" + uuid(), user: userObject(u) };
}
function authError(message, status, code, name = "AuthApiError") {
  const e = new Error(message); e.name = name; e.status = status; e.code = code; e.__isAuthError = true; return e;
}
const pgError = (message, code = "P0001") => ({ message, code, details: null, hint: null });
/** SQL の raise exception（P0001）。処理を止めるために投げる。 */
class Raise { constructor(error) { this.error = error; } }
const raise = (message, code = "P0001") => { throw new Raise(pgError(message, code)); };
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- 時計（日本の今日。rules.js の todayJst と同じ計算） ----------
function nowMs(db) { return db.now ? Date.parse(db.now) : Date.now(); }
function todayJst(db) { return new Date(nowMs(db) + JST_OFFSET_MS).toISOString().slice(0, 10); }
function isDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY_MS);

// ---------- 助けの関数（schema.sql の public.is_* と private.*。どれも呼んだ人を確かめる） ----------
// c = { db, uid }
const isMember = (c, wid) => !!c.uid && c.db.workspace_members.some((m) => m.workspace_id === wid && m.user_id === c.uid);
const isManager = (c, wid) => !!c.uid && c.db.workspace_members.some((m) => m.workspace_id === wid && m.user_id === c.uid && m.role === "manager");
function myStaffId(c, wid) {
  if (!c.uid || !isMember(c, wid)) return null;
  const l = c.db.staff_links.find((x) => x.workspace_id === wid && x.user_id === c.uid);
  return l ? l.staff_id : null;
}
function entryOpen(c, wid, date) {
  if (!c.uid || !isMember(c, wid)) return false;
  const today = todayJst(c.db);
  if (date == null || date < today) return false;
  return c.db.shift_periods.some((p) => p.workspace_id === wid && p.start_date <= date && date <= p.end_date && today <= p.deadline);
}
/** 店長か本人なら、その職場を返す。ほかは null（day_locked は false・day_rows は 99 を返す）。 */
function staffWorkspaceForCaller(c, staffId) {
  if (!c.uid) return null;
  const s = c.db.staff.find((x) => x.id === staffId);
  if (!s) return null;
  if (!isManager(c, s.workspace_id) && staffId !== myStaffId(c, s.workspace_id)) return null;
  return s.workspace_id;
}
function dayLocked(c, staffId, date) {
  if (staffWorkspaceForCaller(c, staffId) === null) return false;
  return c.db.shifts.some((x) => x.staff_id === staffId && x.date === date && (x.status === "cut" || x.edited === true));
}
function dayRows(c, staffId, date) {
  if (staffWorkspaceForCaller(c, staffId) === null) return 99;
  return c.db.shifts.filter((x) => x.staff_id === staffId && x.date === date).length;
}
function canChangeShift(c, wid, staffId, date, status, edited) {
  if (!c.uid) return false;
  if (isManager(c, wid)) return true;
  const mine = myStaffId(c, wid);
  return isMember(c, wid) && mine !== null && staffId === mine && status === "active" && edited === false && entryOpen(c, wid, date);
}

// ---------- RLS のポリシー（無い操作は、だれもできない） ----------
const member = (c, r) => isMember(c, r.workspace_id);
const manager = (c, r) => isManager(c, r.workspace_id);
const POLICIES = {
  workspaces: { select: (c, r) => isMember(c, r.id), delete: (c, r) => isManager(c, r.id) },
  workspace_members: { select: (c, r) => r.user_id === c.uid || isManager(c, r.workspace_id), insert: manager, update: manager, delete: manager },
  staff: { select: member, insert: manager, update: manager, delete: manager },
  shifts: {
    select: (c, r) => isMember(c, r.workspace_id) && (r.status === "active" || isManager(c, r.workspace_id) || r.staff_id === myStaffId(c, r.workspace_id)),
    insert: (c, r) => canChangeShift(c, r.workspace_id, r.staff_id, r.date, r.status, r.edited)
      && (isManager(c, r.workspace_id) || !dayLocked(c, r.staff_id, r.date))
      && dayRows(c, r.staff_id, r.date) < 4,
    update: manager,
    delete: (c, r) => canChangeShift(c, r.workspace_id, r.staff_id, r.date, r.status, r.edited),
  },
  staff_links: {},
  claim_blocks: {},
  shift_periods: { select: member, insert: manager, update: manager, delete: manager },
  required_weekdays: { select: member, insert: manager, update: manager, delete: manager },
  required_dates: { select: member, insert: manager, update: manager, delete: manager },
};
const allowed = (c, t, op, r) => { const p = POLICIES[t][op]; return p ? p(c, r) === true : false; };
const rlsError = (t) => pgError(`new row violates row-level security policy for table "${t}"`, "42501");

// ---------- 列の既定・型・検査・外部キー・一意・除外 ----------
function withDefaults(t, row) {
  const r = { ...row };
  if (t === "shifts") { if (r.status === undefined) r.status = "active"; if (r.edited === undefined) r.edited = false; }
  if (t === "shift_periods" && r.id === undefined) r.id = uuid();
  return r;
}
function checkTypes(t, row) {
  const s = SCHEMA[t];
  for (const c of s.ints ?? []) if (row[c] != null && !Number.isInteger(row[c])) return pgError(`invalid input syntax for type integer: "${row[c]}"`, "22P02");
  for (const c of s.dates ?? []) if (row[c] != null && !isDate(row[c])) return pgError(`invalid input syntax for type date: "${row[c]}"`, "22007");
  for (const c of s.bools ?? []) if (row[c] != null && typeof row[c] !== "boolean") return pgError(`invalid input syntax for type boolean: "${row[c]}"`, "22P02");
  return null;
}
const checkError = (t, name) => pgError(`new row for relation "${t}" violates check constraint "${name}"`, "23514");
function checkConstraints(t, row) {
  for (const c of SCHEMA[t].notNull) if (row[c] == null) return pgError(`null value in column "${c}" of relation "${t}" violates not-null constraint`, "23502");
  if (t === "workspaces" && !(row.iterations >= 1000 && row.iterations <= 10000000)) return checkError(t, "workspaces_iterations_check");
  if (t === "workspace_members" && row.role !== "manager" && row.role !== "member") return checkError(t, "workspace_members_role_check");
  if (t === "staff" && !(typeof row.name_enc === "string" && row.name_enc.startsWith("v1."))) return checkError(t, "staff_name_enc_check");
  if (t === "shifts") {
    if (row.status !== "active" && row.status !== "cut") return checkError(t, "shifts_status_check");
    if (!START_RE.test(String(row.start_time)) || !END_RE.test(String(row.end_time))) return checkError(t, "shifts_time_format");
    if (!(row.start_time < row.end_time)) return checkError(t, "shifts_time_order");
  }
  if (t === "shift_periods" && !(row.start_date <= row.end_date && daysBetween(row.start_date, row.end_date) <= 30)) return checkError(t, "shift_periods_range");
  if (t === "required_weekdays" && !(row.weekday >= 0 && row.weekday <= 6)) return checkError(t, "required_weekdays_weekday_check");
  if ((t === "required_weekdays" || t === "required_dates") && !(row.required >= 0 && row.required <= 99)) return checkError(t, `${t}_required_check`);
  return null;
}
const sameKey = (a, b, cols) => cols.every((c) => a[c] === b[c]);
/** 一意（主キー・shifts_no_duplicate・staff_links_one_per_user）と除外（期間の重なり）。others は自分以外の行。 */
function checkUnique(t, row, others) {
  const dup = (name) => pgError(`duplicate key value violates unique constraint "${name}"`, "23505");
  if (others.some((x) => sameKey(x, row, SCHEMA[t].pk))) return dup(`${t}_pkey`);
  if (t === "shifts" && others.some((x) => sameKey(x, row, ["staff_id", "date", "start_time", "end_time"]))) return dup("shifts_no_duplicate");
  if (t === "staff_links" && others.some((x) => sameKey(x, row, ["workspace_id", "user_id"]))) return dup("staff_links_one_per_user");
  if (t === "shift_periods" && others.some((x) => x.workspace_id === row.workspace_id && x.start_date <= row.end_date && row.start_date <= x.end_date))
    return pgError('conflicting key value violates exclusion constraint "shift_periods_no_overlap"', "23P01");
  return null;
}
function checkForeignKeys(db, t, row) {
  const fk = (name) => pgError(`insert or update on table "${t}" violates foreign key constraint "${name}"`, "23503");
  if (t !== "workspaces" && !db.workspaces.some((w) => w.id === row.workspace_id)) return fk(`${t}_workspace_id_fkey`);
  if (t === "workspace_members" && !db.users.some((u) => u.id === row.user_id)) return fk("workspace_members_user_id_fkey");
  if ((t === "shifts" || t === "staff_links" || t === "claim_blocks")
    && !db.staff.some((s) => s.id === row.staff_id && s.workspace_id === row.workspace_id)) return fk(`${t}_staff_id_workspace_id_fkey`);
  if ((t === "staff_links" || t === "claim_blocks")
    && !db.workspace_members.some((m) => m.workspace_id === row.workspace_id && m.user_id === row.user_id)) return fk(`${t}_workspace_id_user_id_fkey`);
  return null;
}

// ---------- トリガー（before insert / update / delete）。断るときは Raise を投げる ----------
function beforeWrite(c, t, op, oldRow, newRow) {
  const db = c.db;
  if (t === "staff" && op !== "delete") {
    // check_staff_key_version
    const w = db.workspaces.find((x) => x.id === newRow.workspace_id);
    if (!w || newRow.key_version !== w.key_version) raise("鍵の番号が古いです。読みこみ直してから、もう一度やってください");
  }
  if (t === "shifts" && op === "update") {
    // shifts_guard
    if (newRow.id !== oldRow.id || newRow.workspace_id !== oldRow.workspace_id || newRow.staff_id !== oldRow.staff_id || newRow.date !== oldRow.date)
      raise("シフトの日付と人は変えられません。取り消してから入れ直してください");
    if (newRow.start_time !== oldRow.start_time || newRow.end_time !== oldRow.end_time) newRow.edited = true;
    newRow.edited = oldRow.edited === true || newRow.edited === true;
  }
  if (t === "workspace_members" && op !== "insert") {
    // keep_a_manager
    if (oldRow.role === "manager"
      && (op === "delete" || newRow.role !== "manager" || newRow.workspace_id !== oldRow.workspace_id)
      && db.workspaces.some((w) => w.id === oldRow.workspace_id)
      && !db.workspace_members.some((m) => m.workspace_id === oldRow.workspace_id && m.role === "manager" && m.user_id !== oldRow.user_id))
      raise("職場には manager が最低 1 人必要です");
  }
}

/** on delete cascade（消えた行を参照している行も消す）。 */
function cascade(db, t, gone) {
  if (gone.length === 0) return;
  if (t === "workspaces") {
    const ids = gone.map((r) => r.id);
    for (const o of TABLES) if (o !== "workspaces") db[o] = db[o].filter((r) => !ids.includes(r.workspace_id));
  }
  if (t === "workspace_members") {
    for (const o of ["staff_links", "claim_blocks"])
      db[o] = db[o].filter((r) => !gone.some((m) => m.workspace_id === r.workspace_id && m.user_id === r.user_id));
  }
  if (t === "staff") {
    for (const o of ["shifts", "staff_links", "claim_blocks"])
      db[o] = db[o].filter((r) => !gone.some((s) => s.id === r.staff_id && s.workspace_id === r.workspace_id));
  }
}

function pick(row, cols) {
  if (!cols || cols.trim() === "*") return { ...row };
  const out = {};
  for (const c of cols.split(",").map((s) => s.trim()).filter(Boolean)) out[c] = row[c];
  return out;
}
function unknownColumn(t, cols) {
  if (!cols || cols.trim() === "*") return null;
  for (const c of cols.split(",").map((s) => s.trim()).filter(Boolean))
    if (!SCHEMA[t].cols.includes(c)) return c;
  return null;
}

class Query {
  constructor(table) {
    if (!TABLES.includes(table)) this._badTable = table;
    this.table = table; this.op = "select"; this.cols = "*"; this.filters = []; this.orders = [];
    this.lim = null; this.rng = null; this.rows = null; this.mode = "many"; this.wantReturn = false;
    this.onConflict = null; this.ignoreDuplicates = false;
  }
  select(cols = "*") { if (this.op === "select") this.cols = cols; else { this.wantReturn = true; this.cols = cols; } return this; }
  insert(rows) { this.op = "insert"; this.rows = [].concat(rows); return this; }
  upsert(rows, opts = {}) {
    this.op = "upsert"; this.rows = [].concat(rows);
    this.onConflict = opts.onConflict ? String(opts.onConflict).split(",").map((s) => s.trim()) : null;
    this.ignoreDuplicates = opts.ignoreDuplicates === true;
    return this;
  }
  update(values) { this.op = "update"; this.values = values; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
  is(c, v) { this.filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  gt(c, v) { this.filters.push((r) => r[c] > v); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  lt(c, v) { this.filters.push((r) => r[c] < v); return this; }
  lte(c, v) { this.filters.push((r) => r[c] <= v); return this; }
  order(c, opts = {}) { this.orders.push({ c, asc: opts.ascending !== false }); return this; }
  limit(n) { this.lim = n; return this; }
  range(from, to) { this.rng = [from, to]; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }
  then(res, rej) { return this._run().then(res, rej); }
  catch(rej) { return this._run().catch(rej); }
  finally(f) { return this._run().finally(f); }

  async _run() {
    await tick();
    const fail = (error, status = 400, statusText = "Bad Request") => ({ data: null, error, count: null, status, statusText });
    const t = this.table;
    if (this._badTable) return fail(pgError(`relation "public.${t}" does not exist`, "42P01"), 404, "Not Found");
    const db = loadDb();
    const uid = currentUserId();
    const c = { db, uid };
    // 表の権限（grant）。ログインしていない人と、grant の無い表は断る。
    if (!uid || SCHEMA[t].noGrant) return fail(pgError(`permission denied for table ${t}`, "42501"), 401, "Unauthorized");
    const badSelect = unknownColumn(t, this.cols);
    if (badSelect) return fail(pgError(`column ${t}.${badSelect} does not exist`, "42703"));
    const written = this.op === "update" ? [this.values ?? {}] : this.rows ?? [];
    for (const r of written) for (const k of Object.keys(r))
      if (!SCHEMA[t].cols.includes(k)) return fail(pgError(`Could not find the '${k}' column of '${t}' in the schema cache`, "PGRST204"));

    const visibleRows = () => db[t].filter((r) => allowed(c, t, "select", r) && this.filters.every((f) => f(r)));
    let out = [];
    try {
      if (this.op === "select") {
        out = visibleRows();
      } else if (this.op === "insert" || this.op === "upsert") {
        for (const raw of this.rows) {
          const conflictCols = this.onConflict ?? SCHEMA[t].pk;
          const existing = this.op === "upsert" ? db[t].find((x) => sameKey(x, raw, conflictCols)) : null;
          if (existing && this.ignoreDuplicates) continue;
          if (existing) {
            // insert … on conflict do update: 今の行は update のポリシー（using）を通らないと、エラーになる
            const merged = { ...existing, ...raw };
            const typeErr = checkTypes(t, merged); if (typeErr) throw new Raise(typeErr);
            if (!allowed(c, t, "update", existing)) throw new Raise(pgError(`new row violates row-level security policy (USING expression) for table "${t}"`, "42501"));
            beforeWrite(c, t, "update", existing, merged);
            if (!allowed(c, t, "update", merged)) throw new Raise(rlsError(t));
            const e = checkConstraints(t, merged) ?? checkUnique(t, merged, db[t].filter((x) => x !== existing)) ?? checkForeignKeys(db, t, merged);
            if (e) throw new Raise(e);
            Object.assign(existing, merged);
            out.push(existing);
          } else {
            const row = withDefaults(t, raw);
            const typeErr = checkTypes(t, row); if (typeErr) throw new Raise(typeErr);
            beforeWrite(c, t, "insert", null, row);
            if (!allowed(c, t, "insert", row)) throw new Raise(rlsError(t));
            const e = checkConstraints(t, row) ?? checkUnique(t, row, db[t]) ?? checkForeignKeys(db, t, row);
            if (e) throw new Raise(e);
            db[t].push(row);
            out.push(row);
          }
        }
      } else if (this.op === "update") {
        // using を通らない行は、エラーにせず0行（変えない）。
        const targets = visibleRows().filter((r) => allowed(c, t, "update", r));
        const next = [];
        for (const r of targets) {
          const merged = { ...r, ...this.values };
          const typeErr = checkTypes(t, merged); if (typeErr) throw new Raise(typeErr);
          beforeWrite(c, t, "update", r, merged);
          if (!allowed(c, t, "update", merged)) throw new Raise(rlsError(t));
          const e = checkConstraints(t, merged) ?? checkUnique(t, merged, db[t].filter((x) => x !== r)) ?? checkForeignKeys(db, t, merged);
          if (e) throw new Raise(e);
          next.push([r, merged]);
        }
        for (const [r, merged] of next) Object.assign(r, merged);
        out = targets;
      } else {
        const targets = visibleRows().filter((r) => allowed(c, t, "delete", r));
        for (const r of targets) {
          beforeWrite(c, t, "delete", r, null);
          db[t] = db[t].filter((x) => x !== r);
        }
        cascade(db, t, targets);
        out = targets;
      }
    } catch (e) {
      if (e instanceof Raise) return fail(e.error);
      throw e;
    }
    if (this.op !== "select") saveDb(db);

    for (const { c: col, asc } of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
    }
    if (this.rng) out = out.slice(this.rng[0], this.rng[1] + 1);
    if (this.lim != null) out = out.slice(0, this.lim);
    out = out.slice(0, MAX_ROWS);
    const returnsRows = this.op === "select" || this.wantReturn;
    let data = returnsRows ? out.map((r) => pick(r, this.cols)) : null;
    if (returnsRows && this.mode !== "many") {
      if (data.length === 1) data = data[0];
      else if (this.mode === "maybe" && data.length === 0) data = null;
      else return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116", details: `The result contains ${data.length} rows`, hint: null }, count: null, status: 406, statusText: "Not Acceptable" };
    }
    const ok = this.op === "select" ? 200 : this.op === "insert" || this.op === "upsert" ? 201 : returnsRows ? 200 : 204;
    return { data, error: null, count: null, status: ok, statusText: "OK" };
  }
}

// ---------- rpc（public の関数だけ。private の関数は /rpc に出ない） ----------
// ログインしていない人（anon）には実行権が無いので、どれも 42501。
const RPC = {
  create_workspace(c, a) {
    const db = c.db;
    const id = uuid();
    const w = { id, salt: a.p_salt, iterations: a.p_iterations, key_version: 1, verifier: a.p_verifier, created_at: null };
    const e = checkTypes("workspaces", w) ?? checkConstraints("workspaces", w);
    if (e) raise(e.message, e.code);
    db.clock += 1;
    w.created_at = new Date(Date.UTC(2024, 0, 1) + db.clock * 1000).toISOString();
    db.workspaces.push(w);
    db.workspace_members.push({ workspace_id: id, user_id: c.uid, role: "manager" });
    return id;
  },
  rotate_workspace(c, a) {
    const db = c.db;
    if (!isManager(c, a.p_workspace)) raise("この職場の manager だけが合言葉を変えられます");
    if (!Array.isArray(a.p_staff)) raise("p_staff は配列で渡してください");
    const w = db.workspaces.find((x) => x.id === a.p_workspace);
    if (!w || w.key_version !== a.p_key_version) raise("鍵の番号がちがいます。読みこみ直してから、もう一度やってください");
    const ids = a.p_staff.map((e) => e.id);
    const cur = db.staff.filter((s) => s.workspace_id === a.p_workspace).map((s) => s.id);
    if (new Set(ids).size !== ids.length || ids.length !== cur.length || !cur.every((i) => ids.includes(i)))
      raise("スタッフの顔ぶれが変わっています。読みこみ直してから、もう一度やってください");
    if (a.p_staff.some((e) => typeof e.name_enc !== "string" || !e.name_enc.startsWith("v1.")))
      raise('new row for relation "staff" violates check constraint "staff_name_enc_check"', "23514");
    w.salt = a.p_salt; w.iterations = a.p_iterations; w.verifier = a.p_verifier; w.key_version = a.p_key_version + 1;
    for (const e of a.p_staff) { const s = db.staff.find((x) => x.id === e.id); s.name_enc = e.name_enc; s.key_version = w.key_version; }
    return null;
  },
  get_me(c, a) {
    const m = c.db.workspace_members.find((x) => x.workspace_id === a.p_workspace && x.user_id === c.uid);
    if (!m) raise("この職場のメンバーではありません");
    return { role: m.role, staff_id: myStaffId(c, a.p_workspace), schema_version: 2 };
  },
  list_claims(c, a) {
    if (!isMember(c, a.p_workspace)) raise("この職場のメンバーではありません");
    return c.db.staff_links.filter((l) => l.workspace_id === a.p_workspace).map((l) => ({ staff_id: l.staff_id, mine: l.user_id === c.uid }));
  },
  claim_staff(c, a) {
    const db = c.db;
    const s = db.staff.find((x) => x.id === a.p_staff);
    if (!s || !isMember(c, s.workspace_id) || db.claim_blocks.some((b) => b.staff_id === a.p_staff && b.user_id === c.uid))
      raise("その名前は、えらべません。店長に聞いてください");
    if (db.staff_links.some((l) => l.staff_id === a.p_staff)) raise("その名前は、ほかの人がえらんでいます");
    if (db.staff_links.some((l) => l.workspace_id === s.workspace_id && l.user_id === c.uid)) raise("もう自分の名前をえらんでいます");
    db.staff_links.push({ staff_id: a.p_staff, workspace_id: s.workspace_id, user_id: c.uid });
    return null;
  },
  release_staff(c, a) {
    const db = c.db;
    const s = db.staff.find((x) => x.id === a.p_staff);
    if (!s || !isManager(c, s.workspace_id)) raise("これは店長だけができます");
    const l = db.staff_links.find((x) => x.staff_id === a.p_staff);
    if (!l) raise("その名前は、まだえらばれていません");
    db.staff_links = db.staff_links.filter((x) => x !== l);
    if (!db.claim_blocks.some((b) => b.staff_id === a.p_staff && b.user_id === l.user_id))
      db.claim_blocks.push({ staff_id: a.p_staff, workspace_id: s.workspace_id, user_id: l.user_id });
    return null;
  },
};

// ---------- ログインの知らせ（どの client にも届く） ----------
const listeners = new Set();
const emit = (event, session) => listeners.forEach((f) => { try { f(event, session); } catch { /* ignore */ } });
const sessionOrNull = () => { const r = store.get(SESSION_KEY); try { return r ? JSON.parse(r) : null; } catch { return null; } };
function findUser(db, email) { return db.users.find((x) => x.email === String(email).trim().toLowerCase()); }

function createClient(url, key) {
  if (!url) throw new Error("supabaseUrl is required.");
  if (!key) throw new Error("supabaseKey is required.");
  try { new URL(url); } catch { throw new Error("Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL."); }

  const auth = {
    async signInWithPassword({ email, password } = {}) {
      await tick();
      if (!email && !password) return { data: { user: null, session: null }, error: authError("missing email or phone", 400, "validation_failed", "AuthApiError") };
      const u = findUser(loadDb(), email);
      if (!u || u.password !== password)
        return { data: { user: null, session: null }, error: authError("Invalid login credentials", 400, "invalid_credentials") };
      const session = makeSession(u);
      store.set(SESSION_KEY, JSON.stringify(session));
      emit("SIGNED_IN", session);
      return { data: { user: session.user, session }, error: null };
    },
    async signOut() {
      await tick();
      store.del(SESSION_KEY);
      emit("SIGNED_OUT", null);
      return { error: null };
    },
    async getSession() { await tick(); return { data: { session: sessionOrNull() }, error: null }; },
    async getUser() {
      await tick();
      const s = sessionOrNull();
      if (!s) return { data: { user: null }, error: authError("Auth session missing!", 400, undefined, "AuthSessionMissingError") };
      return { data: { user: s.user }, error: null };
    },
    onAuthStateChange(cb) {
      listeners.add(cb);
      setTimeout(() => { const s = sessionOrNull(); try { cb("INITIAL_SESSION", s); } catch { /* ignore */ } }, 0);
      return { data: { subscription: { id: uuid(), callback: cb, unsubscribe: () => listeners.delete(cb) } } };
    },
  };

  return {
    supabaseUrl: url, supabaseKey: key, auth,
    from(table) { return new Query(table); },
    async rpc(name, args = {}) {
      await tick();
      const fn = Object.prototype.hasOwnProperty.call(RPC, name) ? RPC[name] : null;
      if (!fn) return { data: null, error: pgError(`Could not find the function public.${name} in the schema cache`, "PGRST202"), status: 404, statusText: "Not Found", count: null };
      const uid = currentUserId();
      if (!uid) return { data: null, error: pgError(`permission denied for function ${name}`, "42501"), status: 401, statusText: "Unauthorized", count: null };
      const db = loadDb();
      let data;
      try {
        data = fn({ db, uid }, args ?? {});
      } catch (e) {
        if (e instanceof Raise) return { data: null, error: e.error, status: 400, statusText: "Bad Request", count: null };
        throw e;
      }
      saveDb(db);
      return { data: data ?? null, error: null, status: 200, statusText: "OK", count: null };
    },
  };
}

// ---------- テストから DB を外から動かす（メンターがダッシュボードの SQL でやること・時計） ----------
//   insert into workspace_members (workspace_id, user_id, role) values (..., ..., 'member')
function addMember(email, workspaceId, role = "member") {
  const db = loadDb();
  const u = findUser(db, email);
  if (!u) throw new Error("unknown user: " + email);
  if (!db.workspaces.some((w) => w.id === workspaceId)) throw new Error("unknown workspace: " + workspaceId);
  if (role !== "manager" && role !== "member") throw new Error("unknown role: " + role);
  if (!db.workspace_members.some((m) => m.workspace_id === workspaceId && m.user_id === u.id))
    db.workspace_members.push({ workspace_id: workspaceId, user_id: u.id, role });
  saveDb(db);
}
function reset() { store.del(DB_KEY); store.del(SESSION_KEY); }
function dump() { return loadDb(); }
/** サーバーの時計を決める（ISO の時刻）。null で本当の時計に戻す。 */
function setNow(iso) {
  if (iso !== null && Number.isNaN(Date.parse(iso))) throw new Error("invalid time: " + iso);
  const db = loadDb();
  db.now = iso;
  saveDb(db);
}
/** パスワードなしで、その人としてログインする（Node のテスト用）。 */
function signInAs(email) {
  const u = findUser(loadDb(), email);
  if (!u) throw new Error("unknown user: " + email);
  const session = makeSession(u);
  store.set(SESSION_KEY, JSON.stringify(session));
  emit("SIGNED_IN", session);
}
const fakeControl = { addMember, reset, dump, setNow, signInAs };

if (typeof window !== "undefined") {
  window.__fakeSupabaseAddMember = addMember;
  window.__fakeSupabaseReset = reset;
  window.__fakeSupabaseDump = dump;
  window.__fakeSupabaseSetNow = setNow;
}

export { createClient, fakeControl };
const fakeSupabase = { createClient };
export default fakeSupabase;
