// @ts-check
// 暗号化した名前を、バックエンドに保存する層。
// 合言葉と鍵はバックエンドに渡さない。渡すのは salt・回数・verifier・暗号文・日時だけ。

import {
  DEFAULT_ITERATIONS,
  DecryptError,
  checkPassphrase,
  decryptText,
  deriveKey,
  encryptText,
  makeVerifier,
  newSalt,
} from "./crypto.js";
import {
  REASONS,
  isEntryOpen,
  isTimeOk,
  periodProblem,
  requiredFor,
  summarizeDays,
  todayJst,
  weekdayOf,
} from "./rules.js";

/**
 * @typedef {{ salt: string, iterations: number, verifier: string, keyVersion: number }} Workspace 合言葉を変えるたびに 1 ずつ増える番号（keyVersion）つき
 * @typedef {{ id: string, nameEnc: string, keyVersion: number }} StaffRow 名前を暗号化した鍵の番号つき
 * @typedef {{ id: string, staffId: string, date: string, start: string, end: string }} ShiftRow
 * @typedef {{ id: string, staffId: string, date: string, start: string, end: string, status: string, edited: boolean }} ShiftFull 状態（"active" / "cut"）と、店長が時間を変えた印つき
 * @typedef {{ id: string, start: string, end: string, deadline: string }} Period 受付の期間
 * @typedef {{ weekdays: number[], dates: { date: string, required: number }[] }} Required 必要な人数
 * @typedef {{ role: "manager" | "member", staffId: string | null, trial: boolean }} Me 自分の役と、えらんだ名前
 */

/**
 * バックエンドの約束。保存先（メモリ・localStorage・サーバーなど）はこの形に合わせる。
 * @typedef {object} Backend
 * @property {() => Promise<Workspace | null>} getWorkspace
 * @property {(w: Workspace) => Promise<void>} putWorkspace
 * @property {() => Promise<StaffRow[]>} listStaff
 * @property {(rows: StaffRow[]) => Promise<void>} putStaff 渡した行を足す（同じ id は上書き）
 * @property {() => Promise<ShiftRow[]>} listShifts
 * @property {(row: ShiftRow) => Promise<void>} putShift
 * @property {(w: Workspace, staff: StaffRow[]) => Promise<void>} replaceAll 合言葉の変更用。一度に置きかえる。w.keyVersion は「あたらしい」番号（いまの番号 + 1）
 */

/**
 * シフトの希望・期間・人数のために、バックエンドが足して持つもの（設計書 §5「バックエンドの約束」）。
 * @typedef {object} RequestsBackend
 * @property {() => Date} [now] 今の時刻（お試しだけ）。無ければ端末の時計
 * @property {(from?: string, to?: string) => Promise<ShiftFull[]>} listShifts 日付の範囲（両端をふくむ）。引数なしは全部
 * @property {() => Promise<Me>} getMe
 * @property {(role: string) => Promise<void>} setTrialRole
 * @property {() => Promise<{ staffId: string, mine: boolean }[]>} listClaims
 * @property {(staffId: string) => Promise<void>} claimStaff
 * @property {(staffId: string) => Promise<void>} releaseStaff
 * @property {(id: string) => Promise<void>} deleteShift
 * @property {(id: string, status: string) => Promise<void>} setShiftStatus
 * @property {(id: string, start: string, end: string) => Promise<void>} setShiftTime
 * @property {() => Promise<Period[]>} listPeriods
 * @property {(p: { start: string, end: string, deadline: string }) => Promise<void>} putPeriod
 * @property {(id: string, deadline: string) => Promise<void>} setPeriodDeadline
 * @property {(id: string) => Promise<void>} deletePeriod
 * @property {(from: string, to: string) => Promise<Required>} getRequired
 * @property {(weekday: number, required: number) => Promise<void>} putWeekdayRequired
 * @property {(date: string, required: number) => Promise<void>} putDateRequired
 * @property {(date: string) => Promise<void>} deleteDateRequired
 */

/**
 * 希望・期間・人数まで持つバックエンド（local・supabase）。
 * @typedef {Omit<Backend, "listShifts"> & RequestsBackend} FullBackend
 */

/** store.js が先に断るときの文（設計書 §5「メッセージ」）。 */
const TEXT = {
  sameName: "同じ名前の人が、もういます。見分けられる名前にしてください",
  noDateTime: "日付と時間を入れてください",
  step: "時間は30分きざみで入れてください（例: 09:00、09:30）",
  order: "終わりの時間は、始まりより後にしてください（24時までは、終了に 00:00）",
  pickPeriod: "期間をえらんでください",
  noKey: "鍵（key）を渡してください",
  pickName: "名前をえらんでください",
  pickShift: "シフトをえらんでください",
  pickWeekday: "曜日をえらんでください",
  number: "ひとケタか2ケタの数を入れてください",
  noDate: "日付を入れてください",
  periodEnded: "この期間は、もう終わっています",
  closed: "しめきりました",
  unreadable: "（読めない名前）",
  cutMine: "店長が外しました",
  editedMine: "店長が時間を変えました",
  cutAll: "外した",
  editedAll: "時間を変えた",
};

/** 1日に入れられる行の数（cut もふくむ）。rules.js・SQL の day_rows と同じ。 */
const MAX_ROWS_PER_DAY = 4;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COUNT_RE = /^[0-9]{1,2}$/;
const WEEKDAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"];

/**
 * 今の時刻。お試しの backend は now() を持つ。無ければ端末の時計。
 * 表示と「今日」のためだけに使う。日付・しめきりで先に断るのには使わない（端末の時計がずれていることがあるため）。
 * @param {{ now?: () => Date }} backend
 * @returns {Date}
 */
function nowOf(backend) {
  return typeof backend.now === "function" ? backend.now() : new Date();
}

/**
 * "2027-01-05" → "1/5"。形がちがえば、そのまま返す（古い行でも例外にしない）。
 * @param {unknown} date
 * @returns {string}
 */
function monthDay(date) {
  const text = String(date ?? "");
  if (DATE_RE.test(text) === false) return text;
  return `${Number(text.slice(5, 7))}/${Number(text.slice(8, 10))}`;
}

/**
 * "2027-01-05" → "1/5(火)"。
 * @param {unknown} date
 * @returns {string}
 */
function dayLabel(date) {
  const text = String(date ?? "");
  if (DATE_RE.test(text) === false) return text;
  return `${monthDay(text)}(${weekdayOf(text)})`;
}

/**
 * 古い行で値が無くても例外にしない、日付・開始・id の順のくらべ。
 * @param {{ id?: string, date?: string, start?: string }} a
 * @param {{ id?: string, date?: string, start?: string }} b
 * @returns {number}
 */
function byDateStart(a, b) {
  const ka = `${a.date ?? ""}\u0000${a.start ?? ""}\u0000${a.id ?? ""}`;
  const kb = `${b.date ?? ""}\u0000${b.start ?? ""}\u0000${b.id ?? ""}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/**
 * 時間を受け取る部品が、みな通す1つの検査。空・30分きざみでない・終了が開始以前を断る。
 * 終了の "00:00" は "24:00"（その日の終わり）に直す。
 * @param {unknown} start
 * @param {unknown} end
 * @returns {{ start: string, end: string }}
 */
function checkTimes(start, end) {
  if (typeof start !== "string" || typeof end !== "string" || start === "" || end === "") {
    throw new Error(TEXT.noDateTime);
  }
  const last = end === "00:00" ? "24:00" : end;
  if (isTimeOk(start, false) === false || isTimeOk(last, true) === false) {
    throw new Error(TEXT.step);
  }
  if (start >= last) {
    throw new Error(TEXT.order);
  }
  return { start, end: last };
}

/**
 * 鍵が渡されていなければ断る。
 * @param {unknown} key
 */
function requireKey(key) {
  if (key === undefined || key === null) {
    throw new Error(TEXT.noKey);
  }
}

/**
 * select でえらんだ id が空なら、その文で断る。
 * @param {unknown} id
 * @param {string} message
 * @returns {string}
 */
function requireId(id, message) {
  if (typeof id !== "string" || id === "") {
    throw new Error(message);
  }
  return id;
}

/**
 * periodId の期間を引く。空・見つからなければ「期間をえらんでください」。
 * @param {FullBackend} backend
 * @param {unknown} periodId 期間の select の .value
 * @returns {Promise<Period>}
 */
async function findPeriod(backend, periodId) {
  const id = requireId(periodId, TEXT.pickPeriod);
  for (const period of await backend.listPeriods()) {
    if (period.id === id) return period;
  }
  throw new Error(TEXT.pickPeriod);
}

/**
 * 人数の文字（"0"〜"99"）を数にする。ちがえば断る。
 * @param {unknown} value
 * @returns {number}
 */
function toCount(value) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || COUNT_RE.test(text) === false) {
    throw new Error(TEXT.number);
  }
  return Number(text);
}

/**
 * 日付の形でなければ断る。
 * @param {unknown} date
 * @returns {string}
 */
function requireDate(date) {
  if (typeof date !== "string" || DATE_RE.test(date) === false) {
    throw new Error(TEXT.noDate);
  }
  return date;
}

/**
 * 全員の名前を復号する。読めない行は name が null。
 * @param {Backend | FullBackend} backend
 * @param {CryptoKey} key
 * @returns {Promise<{ id: string, name: string | null }[]>}
 */
async function decryptNames(backend, key) {
  const rows = await backend.listStaff();
  const result = [];
  for (const row of rows) {
    try {
      result.push({ id: row.id, name: await decryptText(key, row.nameEnc) });
    } catch (error) {
      if (!(error instanceof DecryptError)) {
        throw error;
      }
      result.push({ id: row.id, name: null });
    }
  }
  return result;
}

/**
 * staffId → 表示する名前。読めない名前・いない人は「（読めない名前）」。
 * @param {FullBackend} backend
 * @param {CryptoKey} key
 * @returns {Promise<(staffId: string) => string>}
 */
async function nameLookup(backend, key) {
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const n of await decryptNames(backend, key)) {
    names.set(n.id, n.name === null ? TEXT.unreadable : n.name);
  }
  return (staffId) => names.get(staffId) ?? TEXT.unreadable;
}

/**
 * シフトを1行足す（店長の addShift と、自分の addMyShift が共通で使う）。
 * 時計に関係ない決まりだけを先に見る: 店長が手を入れた日（スタッフだけ）・同じシフト・1日4つ。
 * 店長が外した同じシフトがあれば、足さずに active に戻す。
 * @param {FullBackend} backend
 * @param {boolean} asManager 店長として足すか
 * @param {{ staffId: string, date: string, start: string, end: string }} row
 * @returns {Promise<ShiftRow>}
 */
async function insertShift(backend, asManager, row) {
  /** @type {ShiftFull[]} */
  const dayRows = [];
  for (const r of await backend.listShifts(row.date, row.date)) {
    if (r.staffId === row.staffId && r.date === row.date) dayRows.push(r);
  }
  if (asManager === false) {
    for (const r of dayRows) {
      if (r.status === "cut" || r.edited === true) throw new Error(REASONS.dayLocked);
    }
  }
  for (const r of dayRows) {
    if (r.start === row.start && r.end === row.end) {
      if (asManager === true && r.status === "cut") {
        await backend.setShiftStatus(r.id, "active");
        return { id: r.id, staffId: row.staffId, date: row.date, start: row.start, end: row.end };
      }
      throw new Error(REASONS.duplicate);
    }
  }
  if (dayRows.length >= MAX_ROWS_PER_DAY) throw new Error(REASONS.dayFull);
  const shift = { id: crypto.randomUUID(), staffId: row.staffId, date: row.date, start: row.start, end: row.end };
  await backend.putShift(shift);
  return shift;
}



/**
 * はじめて合言葉を決める。もうあれば Error。鍵を返す。
 * @param {Backend} backend
 * @param {string} passphrase 合言葉
 * @param {number} [iterations] 鍵づくりの回数。学習者のコードでは渡さない（既定の 600000 を使う）。テスト専用
 * @returns {Promise<CryptoKey>}
 */
export async function setupWorkspace(backend, passphrase, iterations = DEFAULT_ITERATIONS) {
  if (await backend.getWorkspace()) {
    throw new Error("すでに合言葉が決まっています");
  }
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt, iterations);
  const verifier = await makeVerifier(key);
  await backend.putWorkspace({ salt, iterations, verifier, keyVersion: 1 });
  return key;
}

/**
 * 合言葉で鍵をつくり、合っていれば鍵を返す。ちがえば（まだ未設定でも）null。
 * @param {Backend} backend
 * @param {string} passphrase 合言葉
 * @returns {Promise<CryptoKey | null>}
 */
export async function unlock(backend, passphrase) {
  if (!passphrase || !passphrase.trim()) {
    return null;
  }
  const workspace = await backend.getWorkspace();
  if (!workspace) {
    return null;
  }
  const key = await deriveKey(passphrase, workspace.salt, workspace.iterations);
  const ok = await checkPassphrase(key, workspace.verifier);
  return ok ? key : null;
}

/**
 * 名前を暗号化して保存する。前後の空白は除く。空なら Error。
 * 今ある名前と（前後の空白を取って）同じなら Error（同じ名前の人は、画面で見分けられないため）。
 * 渡された鍵がいまの合言葉の鍵でなければ Error（古い鍵で読めない行を足さないため）。
 * @param {Backend} backend
 * @param {CryptoKey} key
 * @param {string} name 名前
 * @returns {Promise<StaffRow>}
 */
export async function addStaff(backend, key, name) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("名前が空です");
  }
  const workspace = await backend.getWorkspace();
  if (!workspace || !(await checkPassphrase(key, workspace.verifier))) {
    throw new Error("合言葉が変わっています。入りなおしてください");
  }
  for (const other of await decryptNames(backend, key)) {
    if (other.name !== null && other.name.trim() === trimmed) {
      throw new Error(TEXT.sameName);
    }
  }
  const row = {
    id: crypto.randomUUID(),
    nameEnc: await encryptText(key, trimmed),
    keyVersion: workspace.keyVersion ?? 1,
  };
  await backend.putStaff([row]);
  return row;
}

/**
 * 全員の名前を復号して返す。読めない行は name が null。
 * claimed は、だれかがもう自分の名前としてえらんだか。mine は、それが自分か。
 * @param {FullBackend} backend
 * @param {CryptoKey} key
 * @returns {Promise<{ id: string, name: string | null, claimed: boolean, mine: boolean }[]>}
 */
export async function listStaffNames(backend, key) {
  requireKey(key);
  /** @type {Map<string, boolean>} */
  const claims = new Map();
  for (const c of await backend.listClaims()) {
    claims.set(c.staffId, c.mine === true);
  }
  const result = [];
  for (const n of await decryptNames(backend, key)) {
    const mine = claims.get(n.id);
    result.push({ id: n.id, name: n.name, claimed: mine !== undefined, mine: mine === true });
  }
  return result;
}

/**
 * シフトを保存する（店長が、代わりに入れる）。staffId がいなければ Error。
 * 時間は30分きざみ。終了の "00:00" は "24:00" に直す。
 * 同じシフトが店長に外されて残っていれば、足さずに active に戻す。
 * @param {FullBackend} backend
 * @param {Omit<ShiftRow, "id">} row
 * @returns {Promise<ShiftRow>}
 */
export async function addShift(backend, row) {
  const staff = await backend.listStaff();
  if (!staff.some((s) => s.id === row.staffId)) {
    throw new Error("その staffId の人がいません");
  }
  if (typeof row.date !== "string" || DATE_RE.test(row.date) === false) {
    throw new Error(TEXT.noDateTime);
  }
  const times = checkTimes(row.start, row.end);
  return insertShift(backend, true, { staffId: row.staffId, date: row.date, start: times.start, end: times.end });
}

/**
 * 自分の役（"manager" / "member"）と、えらんだ名前（無ければ null）。trial はお試しのとき true。
 * @param {FullBackend} backend
 * @returns {Promise<Me>}
 */
export async function getMe(backend) {
  return backend.getMe();
}

/**
 * お試しで役を切りかえる（"manager" / "member"）。えらんだ名前は外れる。本番では断られる。
 * @param {FullBackend} backend
 * @param {string} role
 * @returns {Promise<void>}
 */
export async function setTrialRole(backend, role) {
  await backend.setTrialRole(role);
}

/**
 * 自分の名前をえらぶ。店長もえらべる。
 * @param {FullBackend} backend
 * @param {string} staffId 名前の select の .value
 * @returns {Promise<void>}
 */
export async function claimStaff(backend, staffId) {
  await backend.claimStaff(requireId(staffId, TEXT.pickName));
}

/**
 * 店長。名前とアカウントのひもづけを外す。シフトは消えない。
 * @param {FullBackend} backend
 * @param {string} staffId
 * @returns {Promise<void>}
 */
export async function releaseStaff(backend, staffId) {
  await backend.releaseStaff(requireId(staffId, TEXT.pickName));
}

/**
 * 期間の一覧。まだ終わっていない期間を、はじめの早い順に先に。終わった期間はそのあと、新しい順。
 * label は "1/1(金)〜1/14(木) しめきり 12/25"。
 * @param {FullBackend} backend
 * @returns {Promise<{ id: string, start: string, end: string, deadline: string, label: string }[]>}
 */
export async function listPeriods(backend) {
  const today = todayJst(nowOf(backend));
  const coming = [];
  const ended = [];
  for (const p of await backend.listPeriods()) {
    const item = {
      id: p.id,
      start: p.start,
      end: p.end,
      deadline: p.deadline,
      label: `${dayLabel(p.start)}〜${dayLabel(p.end)} しめきり ${monthDay(p.deadline)}`,
    };
    if (p.end < today) {
      ended.push(item);
    } else {
      coming.push(item);
    }
  }
  coming.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  ended.sort((a, b) => (a.start > b.start ? -1 : a.start < b.start ? 1 : 0));
  return coming.concat(ended);
}

/**
 * 店長。受付の期間を作る。31日まで。ほかの期間と重ならない。
 * @param {FullBackend} backend
 * @param {{ start: string, end: string, deadline: string }} value
 * @returns {Promise<void>}
 */
export async function addPeriod(backend, value) {
  const given = value === null || typeof value !== "object" ? { start: "", end: "", deadline: "" } : value;
  const p = { start: given.start, end: given.end, deadline: given.deadline };
  const problem = periodProblem(await backend.listPeriods(), p);
  if (problem !== "") {
    throw new Error(problem);
  }
  await backend.putPeriod(p);
}

/**
 * 店長。しめきりを変える（のばす・早める）。
 * @param {FullBackend} backend
 * @param {string} periodId 期間の select の .value
 * @param {string} date 新しいしめきり
 * @returns {Promise<void>}
 */
export async function setPeriodDeadline(backend, periodId, date) {
  const period = await findPeriod(backend, periodId);
  const problem = periodProblem(await backend.listPeriods(), { ...period, deadline: date }, period.id);
  if (problem !== "") {
    throw new Error(problem);
  }
  await backend.setPeriodDeadline(period.id, date);
}

/**
 * 店長。期間を消す。シフトは消えない。
 * @param {FullBackend} backend
 * @param {string} periodId
 * @returns {Promise<void>}
 */
export async function deletePeriod(backend, periodId) {
  const period = await findPeriod(backend, periodId);
  await backend.deletePeriod(period.id);
}

/**
 * 自分のシフトを足す。date が表示している期間の中に無ければ断る。
 * 今日との前後としめきりは、ここでは断らずに送る（本番はサーバー、お試しは backend が決める）。
 * @param {FullBackend} backend
 * @param {string} periodId 期間の select の .value
 * @param {{ date: string, start: string, end: string }} value
 * @returns {Promise<ShiftRow>}
 */
export async function addMyShift(backend, periodId, value) {
  const period = await findPeriod(backend, periodId);
  const date = value === null || typeof value !== "object" ? "" : value.date;
  if (typeof date !== "string" || DATE_RE.test(date) === false) {
    throw new Error(TEXT.noDateTime);
  }
  const times = checkTimes(value.start, value.end);
  if (date < period.start || date > period.end) {
    throw new Error(`表示している期間（${monthDay(period.start)}〜${monthDay(period.end)}）の日付を入れてください`);
  }
  const me = await backend.getMe();
  if (me.staffId === null) {
    throw new Error(REASONS.noName);
  }
  return insertShift(backend, me.role === "manager", { staffId: me.staffId, date, start: times.start, end: times.end });
}

/**
 * その期間の自分のシフト。日付・開始の順。名前をえらんでいなければ []。
 * label は "1/5(火) 09:00〜17:00"。note は ""・"店長が外しました"・"店長が時間を変えました"。
 * canCancel は、今その行を自分で取り消せるか。
 * @param {FullBackend} backend
 * @param {string} periodId
 * @returns {Promise<{ id: string, date: string, start: string, end: string, status: string, edited: boolean, canCancel: boolean, label: string, note: string }[]>}
 */
export async function listMyShifts(backend, periodId) {
  const period = await findPeriod(backend, periodId);
  const me = await backend.getMe();
  if (me.staffId === null) {
    return [];
  }
  const periods = await backend.listPeriods();
  const today = todayJst(nowOf(backend));
  const rows = (await backend.listShifts(period.start, period.end)).slice().sort(byDateStart);
  const result = [];
  for (const r of rows) {
    if (r.staffId !== me.staffId) continue;
    let note = "";
    if (r.status === "cut") {
      note = TEXT.cutMine;
    } else if (r.edited === true) {
      note = TEXT.editedMine;
    }
    let canCancel = false;
    if (r.status === "active") {
      canCancel = me.role === "manager" || (r.edited !== true && isEntryOpen(periods, r.date, today));
    }
    result.push({
      id: r.id,
      date: r.date,
      start: r.start,
      end: r.end,
      status: r.status,
      edited: r.edited === true,
      canCancel,
      label: `${dayLabel(r.date)} ${r.start}〜${r.end}`,
      note,
    });
  }
  return result;
}

/**
 * 自分のシフトを取り消す（行を消す）。
 * @param {FullBackend} backend
 * @param {string} shiftId 取り消しの select の .value
 * @returns {Promise<void>}
 */
export async function cancelMyShift(backend, shiftId) {
  await backend.deleteShift(requireId(shiftId, TEXT.pickShift));
}

/**
 * その期間に、今の自分が入れられるか（表示用）。
 * open: 店長ならいつも true。スタッフは、今日がしめきり以前で、期間のおわりが今日以後。
 * text: 「この期間は、もう終わっています」→「1/1〜1/14 分は 12/25 まで」→「しめきりました」。
 * @param {FullBackend} backend
 * @param {string} periodId
 * @returns {Promise<{ deadline: string, open: boolean, text: string }>}
 */
export async function getEntryStatus(backend, periodId) {
  const period = await findPeriod(backend, periodId);
  const me = await backend.getMe();
  const today = todayJst(nowOf(backend));
  const beforeDeadline = today <= period.deadline;
  const notEnded = period.end >= today;
  let text = TEXT.closed;
  if (notEnded === false) {
    text = TEXT.periodEnded;
  } else if (beforeDeadline) {
    text = `${monthDay(period.start)}〜${monthDay(period.end)} 分は ${monthDay(period.deadline)} まで`;
  }
  const open = me.role === "manager" || (beforeDeadline && notEnded);
  return { deadline: period.deadline, open, text };
}

/**
 * 店長。曜日の必要な人数を決める。
 * @param {FullBackend} backend
 * @param {string} weekday "日"〜"土"（option の文字をそのまま）
 * @param {string} required "0"〜"99"
 * @returns {Promise<void>}
 */
export async function setWeekdayRequired(backend, weekday, required) {
  const index = WEEKDAY_NAMES.indexOf(weekday);
  if (index < 0) {
    throw new Error(TEXT.pickWeekday);
  }
  await backend.putWeekdayRequired(index, toCount(required));
}

/**
 * 店長。その日だけの必要な人数を決める（曜日の数より優先）。
 * @param {FullBackend} backend
 * @param {string} date
 * @param {string} required "0"〜"99"
 * @returns {Promise<void>}
 */
export async function setDayRequired(backend, date, required) {
  const day = requireDate(date);
  await backend.putDateRequired(day, toCount(required));
}

/**
 * 店長。その日を曜日の数に戻す。
 * @param {FullBackend} backend
 * @param {string} date
 * @returns {Promise<void>}
 */
export async function clearDayRequired(backend, date) {
  await backend.deleteDateRequired(requireDate(date));
}

/**
 * 全体表。期間の全部の日を、日付の順に。外した行は出さず、数えない。
 * label は "1/5(火)"。who は "さとう 09:00〜17:00、たなか 13:00〜18:00"（いなければ ""）。
 * count は入る人の数（同じ人は1人）。diff = count - required。shortText は足りない日だけ "-1" など、ほかは ""。
 * @param {FullBackend} backend
 * @param {CryptoKey} key
 * @param {string} periodId
 * @returns {Promise<{ date: string, label: string, required: number, special: boolean, count: number, diff: number, short: boolean, shortText: string, who: string, shifts: { id: string, staffId: string, name: string, start: string, end: string, mine: boolean }[] }[]>}
 */
export async function listDayBoard(backend, key, periodId) {
  requireKey(key);
  const period = await findPeriod(backend, periodId);
  const nameOf = await nameLookup(backend, key);
  const me = await backend.getMe();
  const required = await backend.getRequired(period.start, period.end);
  /** @type {ShiftFull[]} */
  const active = [];
  for (const r of (await backend.listShifts(period.start, period.end)).slice().sort(byDateStart)) {
    if (r.status !== "cut") active.push(r);
  }
  /** @type {Set<string>} */
  const specialDays = new Set();
  for (const d of required.dates) {
    specialDays.add(d.date);
  }
  const result = [];
  for (const day of summarizeDays(period, active, required)) {
    const shifts = [];
    const parts = [];
    for (const r of active) {
      if (r.date !== day.date) continue;
      const name = nameOf(r.staffId);
      const mine = me.staffId !== null && r.staffId === me.staffId;
      shifts.push({ id: r.id, staffId: r.staffId, name, start: r.start, end: r.end, mine });
      parts.push(`${name} ${r.start}〜${r.end}`);
    }
    const short = day.diff < 0;
    result.push({
      date: day.date,
      label: dayLabel(day.date),
      required: requiredFor(required, day.date),
      special: specialDays.has(day.date),
      count: day.count,
      diff: day.diff,
      short,
      shortText: short ? String(day.diff) : "",
      who: parts.join("、"),
      shifts,
    });
  }
  return result;
}

/**
 * 店長の一覧。その期間の全員のシフト。外した行もふくむ。日付・開始の順。
 * label は "1/5(火) 09:00〜17:00 さとう"。note は ""・"外した"・"時間を変えた"。
 * @param {FullBackend} backend
 * @param {CryptoKey} key
 * @param {string} periodId
 * @returns {Promise<{ id: string, staffId: string, name: string, date: string, start: string, end: string, status: string, edited: boolean, label: string, note: string }[]>}
 */
export async function listAllShifts(backend, key, periodId) {
  requireKey(key);
  const period = await findPeriod(backend, periodId);
  const nameOf = await nameLookup(backend, key);
  const result = [];
  for (const r of (await backend.listShifts(period.start, period.end)).slice().sort(byDateStart)) {
    const name = nameOf(r.staffId);
    let note = "";
    if (r.status === "cut") {
      note = TEXT.cutAll;
    } else if (r.edited === true) {
      note = TEXT.editedAll;
    }
    result.push({
      id: r.id,
      staffId: r.staffId,
      name,
      date: r.date,
      start: r.start,
      end: r.end,
      status: r.status,
      edited: r.edited === true,
      label: `${dayLabel(r.date)} ${r.start}〜${r.end} ${name}`,
      note,
    });
  }
  return result;
}

/**
 * 店長。シフトを外す（行は残り、本人には「店長が外しました」と出る）。
 * @param {FullBackend} backend
 * @param {string} shiftId
 * @returns {Promise<void>}
 */
export async function cutShift(backend, shiftId) {
  await backend.setShiftStatus(requireId(shiftId, TEXT.pickShift), "cut");
}

/**
 * 店長。シフトの時間を変える（短くする・のばす）。終了の "00:00" は "24:00" に直す。
 * @param {FullBackend} backend
 * @param {string} shiftId
 * @param {{ start: string, end: string }} value
 * @returns {Promise<void>}
 */
export async function changeShiftTime(backend, shiftId, value) {
  const id = requireId(shiftId, TEXT.pickShift);
  const given = value === null || typeof value !== "object" ? { start: "", end: "" } : value;
  const times = checkTimes(given.start, given.end);
  await backend.setShiftTime(id, times.start, times.end);
}

/**
 * 店長。外したシフトを戻す。
 * @param {FullBackend} backend
 * @param {string} shiftId
 * @returns {Promise<void>}
 */
export async function restoreShift(backend, shiftId) {
  await backend.setShiftStatus(requireId(shiftId, TEXT.pickShift), "active");
}

/**
 * 店長。シフトを行ごと消す。
 * @param {FullBackend} backend
 * @param {string} shiftId
 * @returns {Promise<void>}
 */
export async function deleteShift(backend, shiftId) {
  await backend.deleteShift(requireId(shiftId, TEXT.pickShift));
}

/**
 * 合言葉を変える。全員の名前を新しい鍵で作り直してから、replaceAll を1回だけ呼ぶ。
 * 途中で失敗したら、バックエンドは何も変わらない。
 * 読めない行があるときは、その id を並べた Error を投げる（何も変えない）。
 * oldKey がいまの合言葉の鍵でなければ Error。
 * 鍵の番号を 1 つ増やして渡す。サーバー側は、読んだあとにスタッフが増減していたり、
 * 先にだれかが変えていたりすると断る（消さずに Error）。そのときは読みこみ直してやり直す。
 * 注意: 変更の最中に addStaff すると、その行は失われることがある。ただし local と memory の保存先だけで、
 * Supabase の保存先は、顔ぶれがずれていれば断る（消さずに Error）。local と memory は 1 タブでの利用が前提。
 * @param {Backend} backend
 * @param {CryptoKey} oldKey いまの鍵
 * @param {string} newPassphrase あたらしい合言葉
 * @param {number} [iterations] 鍵づくりの回数。学習者のコードでは渡さない（既定の 600000 を使う）。テスト専用
 * @returns {Promise<CryptoKey>}
 */
export async function changePassphrase(
  backend,
  oldKey,
  newPassphrase,
  iterations = DEFAULT_ITERATIONS,
) {
  const workspace = await backend.getWorkspace();
  if (!workspace || !(await checkPassphrase(oldKey, workspace.verifier))) {
    throw new Error("いまの鍵がまちがっています");
  }
  const salt = newSalt();
  const newKey = await deriveKey(newPassphrase, salt, iterations);
  const verifier = await makeVerifier(newKey);
  const oldRows = await backend.listStaff();
  const unreadable = (await decryptNames(backend, oldKey)).filter((n) => n.name === null);
  if (unreadable.length > 0) {
    throw new Error(`読めない行があります: ${unreadable.map((n) => n.id).join(", ")}`);
  }
  const keyVersion = (workspace.keyVersion ?? 1) + 1;
  const newRows = [];
  for (const row of oldRows) {
    const name = await decryptText(oldKey, row.nameEnc);
    newRows.push({
      id: row.id,
      nameEnc: await encryptText(newKey, name),
      keyVersion,
    });
  }
  await backend.replaceAll({ salt, iterations, verifier, keyVersion }, newRows);
  return newKey;
}
