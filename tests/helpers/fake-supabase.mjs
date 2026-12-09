// テスト用の偽の supabase-js（ブラウザ用の ESM）。shift スキーマの RLS（メンバーだけが行を見られる）をまねる。本物の通信はしない。
// Browser test double for @supabase/supabase-js v2 (the parts the codeship shift app uses).
// State lives in localStorage "fake-supabase:db"; the login session in "fake-supabase:session".
// Emulates RLS: a user only sees rows of workspaces they are a member of.

const DB_KEY = "fake-supabase:db";
const SESSION_KEY = "fake-supabase:session";
const MANAGER_ID = "00000000-0000-4000-8000-00000000a001";
const STAFF_ID = "00000000-0000-4000-8000-00000000b002";
const PASSWORD = "test-pass-1234";

const memory = new Map();
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { memory.set(k, v); } },
  del(k) { try { localStorage.removeItem(k); } catch { memory.delete(k); } },
};

function initialDb() {
  return {
    users: [
      { id: MANAGER_ID, email: "manager@example.test", password: PASSWORD },
      { id: STAFF_ID, email: "staff@example.test", password: PASSWORD },
    ],
    workspaces: [], workspace_members: [], staff: [], shifts: [], clock: 0,
  };
}
function loadDb() {
  const raw = store.get(DB_KEY);
  if (raw) { try { return JSON.parse(raw); } catch { /* fall through */ } }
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
const isMember = (db, uid, wid) => !!uid && db.workspace_members.some((m) => m.workspace_id === wid && m.user_id === uid);
const isManager = (db, uid, wid) => !!uid && db.workspace_members.some((m) => m.workspace_id === wid && m.user_id === uid && m.role === "manager");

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
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- tables: RLS ----------
const TABLES = ["workspaces", "workspace_members", "staff", "shifts"];
function visible(db, uid, table, row) {
  if (!uid) return false;
  if (table === "workspaces") return isMember(db, uid, row.id);
  return isMember(db, uid, row.workspace_id);
}
function pick(row, cols) {
  if (!cols || cols.trim() === "*") return { ...row };
  const out = {};
  for (const c of cols.split(",").map((s) => s.trim()).filter(Boolean)) out[c] = row[c];
  return out;
}

function checkRow(db, table, row) {
  // returns an error message or null (constraints + triggers)
  if (table === "staff") {
    if (!row.id || !row.workspace_id) return pgError("null value in column violates not-null constraint", "23502");
    if (typeof row.name_enc !== "string" || !row.name_enc.startsWith("v1.")) return pgError('new row for relation "staff" violates check constraint "staff_name_enc_check"', "23514");
    const w = db.workspaces.find((x) => x.id === row.workspace_id);
    if (!w || row.key_version !== w.key_version) return pgError("鍵の番号が古いです。読みこみ直してから、もう一度やってください");
  }
  if (table === "shifts") {
    for (const c of ["id", "workspace_id", "staff_id", "date", "start_time", "end_time"])
      if (row[c] == null) return pgError(`null value in column "${c}" of relation "shifts" violates not-null constraint`, "23502");
    if (!db.staff.some((s) => s.id === row.staff_id && s.workspace_id === row.workspace_id))
      return pgError('insert or update on table "shifts" violates foreign key constraint', "23503");
  }
  return null;
}

class Query {
  constructor(table) {
    if (!TABLES.includes(table)) this._badTable = table;
    this.table = table; this.op = "select"; this.cols = "*"; this.filters = []; this.orders = [];
    this.lim = null; this.rows = null; this.mode = "many"; this.wantReturn = false;
  }
  select(cols = "*") { if (this.op === "select") this.cols = cols; else { this.wantReturn = true; this.cols = cols; } return this; }
  insert(rows) { this.op = "insert"; this.rows = [].concat(rows); return this; }
  upsert(rows) { this.op = "upsert"; this.rows = [].concat(rows); return this; }
  update(values) { this.op = "update"; this.values = values; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  gt(c, v) { this.filters.push((r) => r[c] > v); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  lt(c, v) { this.filters.push((r) => r[c] < v); return this; }
  lte(c, v) { this.filters.push((r) => r[c] <= v); return this; }
  order(c, opts = {}) { this.orders.push({ c, asc: opts.ascending !== false }); return this; }
  limit(n) { this.lim = n; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }
  then(res, rej) { return this._run().then(res, rej); }
  catch(rej) { return this._run().catch(rej); }
  finally(f) { return this._run().finally(f); }

  async _run() {
    await tick();
    if (this._badTable) return { data: null, error: pgError(`relation "public.${this._badTable}" does not exist`, "42P01"), count: null, status: 404, statusText: "Not Found" };
    const db = loadDb();
    const uid = currentUserId();
    const t = this.table;
    let out = [];
    let error = null;
    if (this.op === "select") {
      out = db[t].filter((r) => visible(db, uid, t, r) && this.filters.every((f) => f(r)));
    } else if (this.op === "insert" || this.op === "upsert") {
      const rlsErr = pgError(`new row violates row-level security policy for table "${t}"`, "42501");
      const added = [];
      for (const row of this.rows) {
        const r = { ...row };
        if (t === "workspaces") { error = rlsErr; break; } // no insert policy: use create_workspace
        const existing = this.op === "upsert" ? db[t].find((x) => x.id === r.id) : null;
        if (t === "workspace_members") {
          if (!isManager(db, uid, r.workspace_id)) { error = rlsErr; break; }
        } else if (!isMember(db, uid, r.workspace_id) || (existing && !isMember(db, uid, existing.workspace_id))) { error = rlsErr; break; }
        const merged = existing ? { ...existing, ...r } : r;
        const c = checkRow(db, t, merged);
        if (c) { error = c; break; }
        if (existing) Object.assign(existing, merged);
        else {
          if (this.op === "insert" && merged.id && db[t].some((x) => x.id === merged.id)) { error = pgError(`duplicate key value violates unique constraint "${t}_pkey"`, "23505"); break; }
          db[t].push(merged);
        }
        added.push(merged);
      }
      if (!error) saveDb(db);
      out = error ? [] : added;
    } else if (this.op === "update" || this.op === "delete") {
      const targets = db[t].filter((r) => visible(db, uid, t, r) && this.filters.every((f) => f(r)));
      if (t === "workspaces" && this.op === "update") out = []; // no update policy
      else if (this.op === "update") {
        for (const r of targets) {
          const merged = { ...r, ...this.values };
          const c = checkRow(db, t, merged);
          if (c) { error = c; break; }
          Object.assign(r, merged);
        }
        out = error ? [] : targets;
      } else {
        const del = targets.filter((r) => t !== "workspaces" && t !== "workspace_members" ? true : isManager(db, uid, t === "workspaces" ? r.id : r.workspace_id));
        db[t] = db[t].filter((r) => !del.includes(r));
        if (t === "workspaces") {
          const ids = del.map((r) => r.id);
          for (const o of ["workspace_members", "staff", "shifts"]) db[o] = db[o].filter((r) => !ids.includes(r.workspace_id));
        }
        if (t === "staff") { const ids = del.map((r) => r.id); db.shifts = db.shifts.filter((s) => !ids.includes(s.staff_id)); }
        out = del;
      }
      if (!error) saveDb(db);
    }
    if (error) return { data: null, error, count: null, status: 400, statusText: "Bad Request" };
    for (const { c, asc } of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1));
    }
    if (this.lim != null) out = out.slice(0, this.lim);
    const returnsRows = this.op === "select" || this.wantReturn;
    let data = returnsRows ? out.map((r) => pick(r, this.cols)) : null;
    if (returnsRows && this.mode !== "many") {
      if (data.length === 1) data = data[0];
      else if (this.mode === "maybe" && data.length === 0) data = null;
      else return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116", details: `The result contains ${data.length} rows`, hint: null }, count: null, status: 406, statusText: "Not Acceptable" };
    }
    const ok = this.op === "select" ? 200 : this.op === "delete" || this.op === "update" ? 204 : 201;
    return { data, error: null, count: null, status: ok, statusText: "OK" };
  }
}

// ---------- rpc ----------
const RPC = {
  create_workspace(db, uid, a) {
    if (!uid) return { error: pgError("permission denied for function create_workspace", "42501") };
    if (!(a.p_iterations >= 1000 && a.p_iterations <= 10000000)) return { error: pgError('new row for relation "workspaces" violates check constraint "workspaces_iterations_check"', "23514") };
    if (a.p_salt == null || a.p_verifier == null) return { error: pgError("null value in column violates not-null constraint", "23502") };
    const id = uuid();
    db.clock += 1;
    db.workspaces.push({ id, salt: a.p_salt, iterations: a.p_iterations, key_version: 1, verifier: a.p_verifier,
      created_at: new Date(Date.UTC(2024, 0, 1) + db.clock * 1000).toISOString() });
    db.workspace_members.push({ workspace_id: id, user_id: uid, role: "manager" });
    return { data: id };
  },
  rotate_workspace(db, uid, a) {
    if (!uid) return { error: pgError("permission denied for function rotate_workspace", "42501") };
    if (!isManager(db, uid, a.p_workspace)) return { error: pgError("この職場の manager だけが合言葉を変えられます") };
    if (!Array.isArray(a.p_staff)) return { error: pgError("p_staff は配列で渡してください") };
    const w = db.workspaces.find((x) => x.id === a.p_workspace);
    if (!w || w.key_version !== a.p_key_version) return { error: pgError("鍵の番号がちがいます。読みこみ直してから、もう一度やってください") };
    const ids = a.p_staff.map((e) => e.id);
    const cur = db.staff.filter((s) => s.workspace_id === a.p_workspace).map((s) => s.id);
    if (new Set(ids).size !== ids.length || ids.length !== cur.length || !cur.every((i) => ids.includes(i)))
      return { error: pgError("スタッフの顔ぶれが変わっています。読みこみ直してから、もう一度やってください") };
    if (a.p_staff.some((e) => typeof e.name_enc !== "string" || !e.name_enc.startsWith("v1.")))
      return { error: pgError('new row for relation "staff" violates check constraint "staff_name_enc_check"', "23514") };
    w.salt = a.p_salt; w.iterations = a.p_iterations; w.verifier = a.p_verifier; w.key_version = a.p_key_version + 1;
    for (const e of a.p_staff) { const s = db.staff.find((x) => x.id === e.id); s.name_enc = e.name_enc; s.key_version = w.key_version; }
    return { data: null };
  },
};

function createClient(url, key, _options) {
  if (!url) throw new Error("supabaseUrl is required.");
  if (!key) throw new Error("supabaseKey is required.");
  try { new URL(url); } catch { throw new Error("Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL."); }
  const listeners = new Set();
  const emit = (event, session) => listeners.forEach((f) => { try { f(event, session); } catch { /* ignore */ } });
  const sessionOrNull = () => { const r = store.get(SESSION_KEY); try { return r ? JSON.parse(r) : null; } catch { return null; } };

  const auth = {
    async signInWithPassword({ email, password } = {}) {
      await tick();
      if (!email && !password) return { data: { user: null, session: null }, error: authError("missing email or phone", 400, "validation_failed", "AuthApiError") };
      const db = loadDb();
      const u = db.users.find((x) => x.email === String(email).trim().toLowerCase());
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
      setTimeout(() => { const s = sessionOrNull(); try { cb(s ? "INITIAL_SESSION" : "INITIAL_SESSION", s); } catch { /* ignore */ } }, 0);
      return { data: { subscription: { id: uuid(), callback: cb, unsubscribe: () => listeners.delete(cb) } } };
    },
  };

  return {
    supabaseUrl: url, supabaseKey: key, auth,
    from(table) { return new Query(table); },
    async rpc(name, args = {}) {
      await tick();
      const fn = RPC[name];
      if (!fn) return { data: null, error: pgError(`Could not find the function public.${name} in the schema cache`, "PGRST202"), status: 404, statusText: "Not Found", count: null };
      const db = loadDb();
      const r = fn(db, currentUserId(), args);
      if (r.error) return { data: null, error: r.error, status: 400, statusText: "Bad Request", count: null };
      saveDb(db);
      return { data: r.data ?? null, error: null, status: 200, statusText: "OK", count: null };
    },
  };
}

// Test helper: what the mentor does in the dashboard with SQL
//   insert into workspace_members (workspace_id, user_id, role) values (..., ..., 'member')
function addMember(email, workspaceId, role = "member") {
  const db = loadDb();
  const u = db.users.find((x) => x.email === String(email).toLowerCase());
  if (!u) throw new Error("unknown user: " + email);
  if (!db.workspaces.some((w) => w.id === workspaceId)) throw new Error("unknown workspace: " + workspaceId);
  if (!db.workspace_members.some((m) => m.workspace_id === workspaceId && m.user_id === u.id))
    db.workspace_members.push({ workspace_id: workspaceId, user_id: u.id, role });
  saveDb(db);
}
if (typeof window !== "undefined") {
  window.__fakeSupabaseAddMember = addMember;
  window.__fakeSupabaseReset = () => { store.del(DB_KEY); store.del(SESSION_KEY); };
  window.__fakeSupabaseDump = () => loadDb();
}

export { createClient };
export default { createClient };
