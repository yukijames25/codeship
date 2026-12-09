// @ts-check
// シフト管理アプリのひな形です。
// 名前は lib/store.js を通して、ブラウザの中で暗号化してから保存します。
// 合言葉と鍵は、この下の変数にだけ持ちます（保存も送信もしません）。
// lib/ の中のファイル（暗号化の部分）は、書きかえないでください。
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { createLocalBackend } from "./lib/local-backend.js";
import { addShift, addStaff, listStaffNames, setupWorkspace, unlock } from "./lib/store.js";
import { createSupabaseBackend } from "./lib/supabase-backend.js";

/** 合言葉の最小の長さ。長いほど名前を守れます */
const MIN_LENGTH = 12;
/** お試しモードで、ブラウザに保存するときのキーの先頭 */
const TRIAL_PREFIX = "shift-trial:";

/** @type {any} Supabase につなぐもの（お試しモードでは null） */
let client = null;
/** @type {any} 保存先（Supabase か、お試しモードのブラウザ） */
let backend = null;
/** @type {CryptoKey | null} 合言葉からつくった鍵。ひらいている間だけ持つ */
let key = null;
/** 処理の途中なら true。その間はボタンを押せなくする（2回押しを防ぐ） */
let busy = false;

/**
 * id から要素を取る。
 * @param {string} id
 * @returns {any}
 */
function el(id) {
  return document.getElementById(id);
}

/**
 * 画面の上に出すメッセージを書きかえる。
 * @param {string} text
 */
function say(text) {
  el("message").textContent = text;
}

/**
 * 画面のうち、ひとつだけを見せる。
 * @param {"config" | "login" | "setup" | "unlock" | "main"} name
 */
function show(name) {
  for (const id of ["config", "login", "setup", "unlock", "main"]) {
    el(`${id}-screen`).hidden = id !== name;
  }
  // ログアウトのボタンは、ログインの前の画面では隠す
  el("logout-button").hidden = name === "config" || name === "login";
}

/**
 * 処理の途中かどうかを切りかえる。途中の間は、全部のボタンを押せなくする。
 * @param {boolean} value
 */
function setBusy(value) {
  busy = value;
  for (const button of document.querySelectorAll("button")) {
    button.disabled = value;
  }
  // 処理中のメッセージは、エラーと見分けられるように灰色にする（style.css の .busy）
  el("message").classList.toggle("busy", value);
}

/**
 * 時間のかかる処理をしている間、メッセージを出す。エラーは画面に出す。
 * 処理の途中で、もう一度ボタンが押されても、何もしない。
 * @param {string} message 処理中のメッセージ
 * @param {() => Promise<void>} work
 */
async function guarded(message, work) {
  if (busy) return;
  setBusy(true);
  say(message);
  try {
    await work();
  } catch (error) {
    say(error instanceof Error ? error.message : "うまくいきませんでした");
  } finally {
    setBusy(false);
  }
}

/** 最初の画面を決める。config.js が空なら、書いてもらう画面を出す。 */
async function start() {
  key = null;
  backend = null;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    show("config");
    return;
  }
  // Supabase につなぐものは、1回だけつくる
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  // まずログインの画面を出しておく。前のログインが残っていれば、そのまま先へ進む
  show("login");
  const { data } = await client.auth.getSession();
  if (data.session) await afterLogin();
}

/**
 * お試しモードで使う保存先を選ぶ。
 * プレビューの中などで localStorage が使えないときは、メモリに入れる（画面を閉じると消える）。
 * @returns {any}
 */
function trialStorage() {
  try {
    localStorage.getItem(TRIAL_PREFIX);
    return localStorage;
  } catch {
    const memory = new Map();
    return {
      getItem: (/** @type {string} */ name) => (memory.has(name) ? memory.get(name) : null),
      setItem: (/** @type {string} */ name, /** @type {string} */ value) => memory.set(name, value),
    };
  }
}

/** お試しモードのボタン。Supabase を使わず、このブラウザの中だけで動かす。 */
function onTrial() {
  backend = createLocalBackend(trialStorage(), TRIAL_PREFIX);
  return guarded("", openPassScreen);
}

/** ログインのボタン。メールとパスワードで Supabase にログインする。 */
function onLogin() {
  return guarded("ログインしています…", async () => {
    const { error } = await client.auth.signInWithPassword({
      email: el("login-email").value,
      password: el("login-password").value,
    });
    el("login-password").value = "";
    if (error && error.status === 400) return say("メールアドレスかパスワードが違います");
    if (error) return say(`ログインできませんでした: ${error.message}`);
    say("");
    await afterLogin();
  });
}

/** ログインしたあと、自分の職場を探して、合言葉の画面へ進む。 */
async function afterLogin() {
  const workspaceId = await findWorkspaceId();
  backend = createSupabaseBackend(client, workspaceId);
  await openPassScreen();
}

/**
 * 自分が入っている職場の id を探す。まだどこにも入っていなければ null。
 * RLS で、自分が入っている職場の行だけが見える。
 * いくつもあるときは、いちばん古い職場を選ぶ（毎回同じ職場がひらくように）。
 * @returns {Promise<string | null>}
 */
async function findWorkspaceId() {
  const { data, error } = await client
    .from("workspaces")
    .select("id")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);
  if (error) throw new Error(`職場を読めませんでした: ${error.message}`);
  return data.length > 0 ? data[0].id : null;
}

/** 合言葉がまだ無ければ決める画面、あれば入れる画面を出す。 */
async function openPassScreen() {
  key = null;
  show((await backend.getWorkspace()) ? "unlock" : "setup");
}

/** 合言葉を決めるボタン（はじめての1回だけ）。 */
function onSetup() {
  // 前後の空白は、鍵をつくるときに取られる。ここでも同じ値で確かめる
  const pass1 = el("setup-pass1").value.trim();
  const pass2 = el("setup-pass2").value.trim();
  if (pass1.length < MIN_LENGTH) return say(`合言葉は${MIN_LENGTH}文字以上にしてください`);
  if (pass1 !== pass2) return say("確認用の合言葉が合っていません");
  return guarded("準備しています…", async () => {
    key = await setupWorkspace(backend, pass1);
    el("setup-pass1").value = "";
    el("setup-pass2").value = "";
    await openMain();
  });
}

/** 合言葉を入れて、ひらくボタン。 */
function onUnlock() {
  return guarded("確かめています…", async () => {
    const found = await unlock(backend, el("unlock-pass").value);
    if (!found) return say("合言葉が違います");
    key = found;
    el("unlock-pass").value = "";
    await openMain();
  });
}

/** シフトの画面をひらく。 */
async function openMain() {
  say("");
  show("main");
  await render();
}

/** 名前の選択肢と、シフトの一覧を描きなおす。 */
async function render() {
  if (!key) return;
  const names = await listStaffNames(backend, key);
  const nameOf = new Map(names.map((n) => [n.id, n.name ?? "（読めない名前）"]));
  el("shift-staff").replaceChildren(...names.map((n) => new Option(nameOf.get(n.id), n.id)));
  const shifts = await backend.listShifts();
  shifts.sort((/** @type {any} */ a, /** @type {any} */ b) => (a.date + a.start).localeCompare(b.date + b.start));
  const rows = shifts.map((/** @type {any} */ s) => makeRow(s, nameOf.get(s.staffId) ?? "（読めない名前）"));
  document.querySelector("#shift-table tbody")?.replaceChildren(...rows);
}

/**
 * 一覧の1行をつくる。名前は textContent で入れる（HTML として読ませない）。
 * @param {{ date: string, start: string, end: string }} shift
 * @param {string} name
 * @returns {HTMLTableRowElement}
 */
function makeRow(shift, name) {
  const tr = document.createElement("tr");
  for (const text of [shift.date, `${shift.start}〜${shift.end}`, name]) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  }
  return tr;
}

/** スタッフを足すボタン。名前は addStaff の中で暗号化される。 */
function onStaff() {
  return guarded("", async () => {
    if (!key) return;
    await addStaff(backend, key, el("staff-name").value);
    el("staff-name").value = "";
    say("");
    await render();
  });
}

/** シフトを足すボタン。 */
function onShift() {
  const shift = {
    staffId: el("shift-staff").value,
    date: el("shift-date").value,
    start: el("shift-start").value,
    end: el("shift-end").value,
  };
  if (!shift.staffId) return say("先にスタッフを足してください");
  if (!shift.date || !shift.start || !shift.end) return say("日付と時間を入れてください");
  return guarded("", async () => {
    await addShift(backend, shift);
    say("");
    await render();
  });
}

/** ログアウトのボタン。鍵を忘れて、最初の画面へ戻る。 */
function onLogout() {
  return guarded("", async () => {
    key = null;
    // 隠すだけでは読める名前がページの中に残るので、選択肢と表を空にする
    el("shift-staff").replaceChildren();
    document.querySelector("#shift-table tbody")?.replaceChildren();
    for (const id of ["login-password", "setup-pass1", "setup-pass2", "unlock-pass"]) {
      /** @type {HTMLInputElement} */ (el(id)).value = "";
    }
    if (client) await client.auth.signOut();
    say("");
    await start();
  });
}

// codeship のプレビューでは <form> の送信が止められるので、button と click を使います
el("trial-button").addEventListener("click", onTrial);
el("login-button").addEventListener("click", onLogin);
el("setup-button").addEventListener("click", onSetup);
el("unlock-button").addEventListener("click", onUnlock);
el("staff-button").addEventListener("click", onStaff);
el("shift-button").addEventListener("click", onShift);
el("logout-button").addEventListener("click", onLogout);
guarded("", start);
