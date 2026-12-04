// @ts-check
// 名前を暗号化するシフト表の見本。合言葉と鍵は、この下の変数にだけ持つ（保存しない）。
import { createLocalBackend } from "../local-backend.js";
import { addShift, addStaff, changePassphrase, listStaffNames, setupWorkspace, unlock } from "../store.js";

const MIN_LENGTH = 8;
const backend = createLocalBackend(localStorage);
/** @type {CryptoKey | null} ひらいている間だけ持つ鍵 */
let key = null;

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
 * 3つの画面のうち、ひとつだけを見せる。
 * @param {"setup" | "unlock" | "main"} name
 */
function show(name) {
  for (const id of ["setup", "unlock", "main"]) {
    el(`${id}-screen`).hidden = id !== name;
  }
}

/** 最初の画面を決める。合言葉がまだ無ければ設定、あれば入力の画面。 */
async function start() {
  key = null;
  show((await backend.getWorkspace()) ? "unlock" : "setup");
}

/**
 * 名前の一覧とシフトの表を描きなおす。
 * @returns {Promise<void>}
 */
async function render() {
  if (!key) return;
  const names = await listStaffNames(backend, key);
  const nameOf = new Map(names.map((n) => [n.id, n.name ?? "（読めない名前）"]));
  const select = el("shift-staff");
  select.replaceChildren(...names.map((n) => new Option(nameOf.get(n.id), n.id)));
  const body = document.querySelector("#shift-table tbody");
  const shifts = (await backend.listShifts()).slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  body.replaceChildren(...shifts.map((s) => makeRow(s, nameOf.get(s.staffId) ?? "（読めない名前）")));
}

/**
 * 表の1行をつくる。
 * @param {{ date: string, start: string, end: string }} shift
 * @param {string} name
 * @returns {HTMLTableRowElement}
 */
function makeRow(shift, name) {
  const tr = document.createElement("tr");
  for (const text of [shift.date, name, `${shift.start}〜${shift.end}`]) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  }
  return tr;
}

/**
 * 時間のかかる処理をしている間、メッセージを出す。エラーは画面に出す。
 * @param {string} busy 処理中のメッセージ
 * @param {() => Promise<void>} work
 */
async function guarded(busy, work) {
  say(busy);
  try {
    await work();
  } catch (error) {
    say(error instanceof Error ? error.message : "うまくいきませんでした");
  }
}

/**
 * 初回設定のフォーム。
 * @param {Event} event
 */
function onSetup(event) {
  event.preventDefault();
  const pass1 = el("setup-pass1").value;
  const pass2 = el("setup-pass2").value;
  if (pass1.trim().length < MIN_LENGTH) return say(`合言葉は${MIN_LENGTH}文字以上にします`);
  if (pass1 !== pass2) return say("確認用の合言葉が合っていません");
  return guarded("準備しています…", async () => {
    key = await setupWorkspace(backend, pass1);
    el("setup-pass1").value = el("setup-pass2").value = "";
    say("");
    show("main");
    await render();
  });
}

/**
 * 合言葉を入れるフォーム。
 * @param {Event} event
 */
function onUnlock(event) {
  event.preventDefault();
  return guarded("確かめています…", async () => {
    const found = await unlock(backend, el("unlock-pass").value);
    if (!found) return say("合言葉が違います");
    key = found;
    el("unlock-pass").value = "";
    say("");
    show("main");
    await render();
  });
}

/**
 * スタッフを足すフォーム。
 * @param {Event} event
 */
function onStaff(event) {
  event.preventDefault();
  return guarded("", async () => {
    if (!key) return;
    await addStaff(backend, key, el("staff-name").value);
    el("staff-name").value = "";
    await render();
  });
}

/**
 * シフトを足すフォーム。
 * @param {Event} event
 */
function onShift(event) {
  event.preventDefault();
  return guarded("", async () => {
    await addShift(backend, {
      staffId: el("shift-staff").value,
      date: el("shift-date").value,
      start: el("shift-start").value,
      end: el("shift-end").value,
    });
    await render();
  });
}

/**
 * 合言葉を変えるフォーム。エラーの文はそのまま見せる。
 * @param {Event} event
 */
function onChange(event) {
  event.preventDefault();
  const next = el("change-pass").value;
  if (next.trim().length < MIN_LENGTH) return say(`合言葉は${MIN_LENGTH}文字以上にします`);
  return guarded("つくり直しています…", async () => {
    if (!key) return;
    key = await changePassphrase(backend, key, next);
    el("change-pass").value = "";
    say("合言葉を変えました");
    await render();
  });
}

/** localStorage の中身を、そのまま表示する。 */
function onServerView() {
  const lines = Object.keys(localStorage).map((name) => `${name}\n${localStorage.getItem(name)}`);
  const view = el("server-view");
  view.textContent = lines.join("\n\n") || "（まだ何も入っていません）";
  view.hidden = false;
}

el("setup-form").addEventListener("submit", onSetup);
el("unlock-form").addEventListener("submit", onUnlock);
el("staff-form").addEventListener("submit", onStaff);
el("shift-form").addEventListener("submit", onShift);
el("change-form").addEventListener("submit", onChange);
el("server-button").addEventListener("click", onServerView);
start();
