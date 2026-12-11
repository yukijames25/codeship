// @ts-check
// シフト管理アプリのひな形です。
// 名前は lib/store.js を通して、ブラウザの中で暗号化してから保存します。
// 合言葉と鍵は、この下の変数にだけ持ちます（保存も送信もしません）。
// lib/ の中のファイル（暗号化の部分）は、書きかえないでください。
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { createLocalBackend } from "./lib/local-backend.js";
import {
  addMyShift,
  addPeriod,
  addShift,
  addStaff,
  cancelMyShift,
  changeShiftTime,
  claimStaff,
  clearDayRequired,
  cutShift,
  getEntryStatus,
  getMe,
  listAllShifts,
  listDayBoard,
  listMyShifts,
  listPeriods,
  listStaffNames,
  setDayRequired,
  setPeriodDeadline,
  setTrialRole,
  setupWorkspace,
  setWeekdayRequired,
  unlock,
} from "./lib/store.js";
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
/** @type {{ role: string, staffId: string | null, trial: boolean } | null} 自分の役と、えらんだ名前（getMe の答え） */
let me = null;
/** 表示している受付の期間の id（期間の select の .value）。期間が無ければ "" */
let periodId = "";
/** @type {"me" | "all" | "manager"} 見せている区切り */
let tab = "me";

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

/**
 * シフトの画面をひらく。先に自分の役を聞く（データベースが古ければ、ここでメッセージが出る）。
 * はじめに見せる区切りは、店長なら「店長」、スタッフなら「わたし」。
 */
async function openMain() {
  me = await getMe(backend);
  tab = me.role === "manager" ? "manager" : "me";
  periodId = "";
  say("");
  show("main");
  await render();
}

/** 区切りを切りかえる。「店長」は、役が店長のときだけ見せる。 */
function showTab() {
  if (me === null || me.role !== "manager") {
    if (tab === "manager") tab = "me";
  }
  el("tab-manager").hidden = me === null || me.role !== "manager";
  el("me-section").hidden = tab !== "me";
  el("all-section").hidden = tab !== "all";
  el("manager-section").hidden = tab !== "manager";
  el("tab-me").className = tab === "me" ? "current" : "";
  el("tab-all").className = tab === "all" ? "current" : "";
  el("tab-manager").className = tab === "manager" ? "current" : "";
}

/** 画面の全部を描きなおす（処理のたびに呼ぶ）。 */
async function render() {
  if (!key || me === null) return;
  // お試しのときだけ、役の切りかえの行を出す。切りかえの欄は今の役に合わせる
  el("trial-row").hidden = me.trial === false;
  el("trial-role").value = me.role;
  showTab();
  await renderNames();
  await renderPeriods();
  await renderMe();
  await renderBoard();
  await renderManager();
}

/** 名前の select（店長のシフトを足す欄と、自分の名前をえらぶ欄）。 */
async function renderNames() {
  const names = await listStaffNames(backend, key);
  const staffSelect = el("shift-staff");
  const claimSelect = el("claim-select");
  staffSelect.replaceChildren();
  claimSelect.replaceChildren();
  for (const person of names) {
    const name = person.name === null ? "（読めない名前）" : person.name;
    staffSelect.append(new Option(name, person.id));
    // えらべるのは、まだだれもえらんでいない名前だけ
    if (person.claimed === false) {
      claimSelect.append(new Option(name, person.id));
    }
  }
  const none = claimSelect.options.length === 0;
  el("claim-empty").hidden = none === false;
  claimSelect.hidden = none;
  el("claim-button").hidden = none;
}

/** 期間の select。表示している期間が消えていたら、いちばん上（まだ終わっていない、いちばん早い期間）にする。 */
async function renderPeriods() {
  const select = el("period-select");
  const list = await listPeriods(backend);
  select.replaceChildren();
  let found = false;
  for (const p of list) {
    select.append(new Option(p.label, p.id));
    if (p.id === periodId) found = true;
  }
  if (found === false) {
    periodId = list.length > 0 ? list[0].id : "";
  }
  select.value = periodId;
  el("period-empty").hidden = list.length > 0;
}

/** わたし: 名前をえらぶ欄、しめきりの文、入力の欄、自分の一覧、取り消しの select。 */
async function renderMe() {
  if (me === null) return;
  el("claim-box").hidden = me.staffId !== null;
  el("my-box").hidden = me.staffId === null;
  const list = el("my-list");
  const cancelSelect = el("cancel-select");
  list.replaceChildren();
  cancelSelect.replaceChildren();
  if (periodId === "") {
    el("entry-status").textContent = "";
    el("entry-box").hidden = true;
    el("my-empty").hidden = false;
    return;
  }
  const status = await getEntryStatus(backend, periodId);
  el("entry-status").textContent = status.text;
  // しめきりのあとは、入力の欄ごと隠す（disabled は2回押し防止が戻してしまうので使わない）
  el("entry-box").hidden = status.open === false;
  const shifts = await listMyShifts(backend, periodId);
  for (const shift of shifts) {
    const li = document.createElement("li");
    li.textContent = shift.label;
    if (shift.note !== "") {
      const state = document.createElement("span");
      state.className = "state";
      state.textContent = shift.note;
      li.append(state);
    }
    list.append(li);
    if (shift.canCancel === true) {
      cancelSelect.append(new Option(shift.label, shift.id));
    }
  }
  el("my-empty").hidden = shifts.length > 0;
}

/** みんな: 期間の全部の日と、入る人と、不足。 */
async function renderBoard() {
  const tbody = el("board-table").querySelector("tbody");
  tbody.replaceChildren();
  if (periodId === "") return;
  for (const day of await listDayBoard(backend, key, periodId)) {
    const tr = document.createElement("tr");
    const shortCell = document.createElement("td");
    shortCell.textContent = day.shortText;
    // 足りない日だけ赤にする
    if (day.short === true) {
      shortCell.className = "short";
    }
    tr.append(makeCell(day.label), makeCell(day.who), shortCell);
    tbody.append(tr);
  }
}

/** 店長: 表示している期間の一覧と、「シフトを削る」の select。 */
async function renderManager() {
  const tbody = el("shift-table").querySelector("tbody");
  const trimSelect = el("trim-select");
  tbody.replaceChildren();
  trimSelect.replaceChildren();
  if (me === null || me.role !== "manager") return;
  if (periodId === "") return;
  for (const shift of await listAllShifts(backend, key, periodId)) {
    const tr = document.createElement("tr");
    tr.append(makeCell(shift.label), makeCell(shift.note));
    tbody.append(tr);
    // 削れるのは、外していない行だけ
    if (shift.status === "active") {
      trimSelect.append(new Option(shift.label, shift.id));
    }
  }
}

/**
 * 表の1マスをつくる。名前は textContent で入れる（HTML として読ませない）。
 * @param {string} text
 * @returns {HTMLTableCellElement}
 */
function makeCell(text) {
  const td = document.createElement("td");
  td.textContent = text;
  return td;
}

/** 区切りのボタン（わたし）。 */
function onTabMe() {
  tab = "me";
  showTab();
}

/** 区切りのボタン（みんな）。 */
function onTabAll() {
  tab = "all";
  showTab();
}

/** 区切りのボタン（店長）。 */
function onTabManager() {
  tab = "manager";
  showTab();
}

/** お試しで役を切りかえるボタン。えらんだ名前は外れる。 */
function onTrialRole() {
  return guarded("", async () => {
    await setTrialRole(backend, el("trial-role").value);
    me = await getMe(backend);
    tab = me.role === "manager" ? "manager" : "me";
    say("");
    await render();
  });
}

/** 自分の名前をえらぶボタン。 */
function onClaim() {
  return guarded("", async () => {
    await claimStaff(backend, el("claim-select").value);
    me = await getMe(backend);
    say("");
    await render();
  });
}

/** 店長: 受付の期間をつくるボタン。 */
function onAddPeriod() {
  return guarded("", async () => {
    await addPeriod(backend, {
      start: el("period-start").value,
      end: el("period-end").value,
      deadline: el("period-deadline").value,
    });
    say("");
    await render();
  });
}

/** 期間の「表示する」ボタン。 */
function onShowPeriod() {
  return guarded("", async () => {
    periodId = el("period-select").value;
    say("");
    await render();
    if (periodId === "") say("期間をえらんでください");
  });
}

/** わたし: 自分のシフトを入れるボタン。 */
function onMyShift() {
  return guarded("", async () => {
    await addMyShift(backend, periodId, {
      date: el("my-date").value,
      start: el("my-start").value,
      end: el("my-end").value,
    });
    say("");
    await render();
  });
}

/** わたし: 自分のシフトを取り消すボタン。 */
function onCancel() {
  return guarded("", async () => {
    await cancelMyShift(backend, el("cancel-select").value);
    say("");
    await render();
  });
}

/** 店長: 表示している期間のしめきりを変えるボタン。 */
function onDeadline() {
  return guarded("", async () => {
    await setPeriodDeadline(backend, periodId, el("deadline-date").value);
    say("");
    await render();
  });
}

/** 店長: 曜日の必要な人数を決めるボタン。 */
function onWeekdayRequired() {
  return guarded("", async () => {
    await setWeekdayRequired(backend, el("weekday-select").value, el("weekday-required").value);
    say("");
    await render();
  });
}

/** 店長: その日だけの必要な人数を決めるボタン。 */
function onDayRequired() {
  return guarded("", async () => {
    await setDayRequired(backend, el("day-date").value, el("day-required").value);
    say("");
    await render();
  });
}

/** 店長: その日を曜日の数に戻すボタン。 */
function onClearDayRequired() {
  return guarded("", async () => {
    await clearDayRequired(backend, el("day-date").value);
    say("");
    await render();
  });
}

/** 店長: えらんだシフトを外すボタン。 */
function onCut() {
  return guarded("", async () => {
    await cutShift(backend, el("trim-select").value);
    say("");
    await render();
  });
}

/** 店長: えらんだシフトの時間を変えるボタン。 */
function onChangeTime() {
  return guarded("", async () => {
    await changeShiftTime(backend, el("trim-select").value, {
      start: el("trim-start").value,
      end: el("trim-end").value,
    });
    say("");
    await render();
  });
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
    me = null;
    periodId = "";
    // 隠すだけでは読める名前がページの中に残るので、選択肢と表を空にする
    for (const id of ["shift-staff", "claim-select", "trim-select", "cancel-select", "period-select", "my-list"]) {
      el(id).replaceChildren();
    }
    for (const id of ["shift-table", "board-table"]) {
      el(id).querySelector("tbody").replaceChildren();
    }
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
el("tab-me").addEventListener("click", onTabMe);
el("tab-all").addEventListener("click", onTabAll);
el("tab-manager").addEventListener("click", onTabManager);
el("trial-role-button").addEventListener("click", onTrialRole);
el("claim-button").addEventListener("click", onClaim);
el("period-button").addEventListener("click", onShowPeriod);
el("period-add-button").addEventListener("click", onAddPeriod);
el("my-button").addEventListener("click", onMyShift);
el("cancel-button").addEventListener("click", onCancel);
el("deadline-button").addEventListener("click", onDeadline);
el("weekday-button").addEventListener("click", onWeekdayRequired);
el("day-button").addEventListener("click", onDayRequired);
el("day-clear-button").addEventListener("click", onClearDayRequired);
el("cut-button").addEventListener("click", onCut);
el("time-button").addEventListener("click", onChangeTime);
guarded("", start);
