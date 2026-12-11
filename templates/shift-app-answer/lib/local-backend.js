// @ts-check
// localStorage（または同じ形の Storage）に保存するバックエンド。お試しモードで使う。
// 中身は salt・verifier・暗号化した名前・シフトの日時・状態・期間・人数・お試しの役だけ。
// 書きこみは rules.js の決まりで検査して、本番のサーバーと同じものを断る。
// これは練習のため（端末の中だけ）で、守りではない。本番はサーバーの RLS と関数が守る。

import {
  REASONS,
  canAddShift,
  canChangeShift,
  isTimeOk,
  managerOnly,
  periodProblem,
  todayJst,
} from "./rules.js";

/** @typedef {import("./store.js").Backend} Backend */

/**
 * @typedef {{ id: string, staffId: string, date: string, start: string, end: string, status: "active" | "cut", edited: boolean }} ShiftFull
 * @typedef {{ id: string, start: string, end: string, deadline: string }} Period
 * @typedef {{ weekdays: number[], dates: { date: string, required: number }[] }} Required
 * @typedef {{ role: "manager" | "member", staffId: string | null, trial: boolean }} Me
 * @typedef {{ role: "manager" | "member", myStaffId: string | null, periods: Period[], required: Required }} Extra
 */

/**
 * お試しのバックエンドが、Backend に足して持つもの（設計書 §5「バックエンドの約束」）。
 * @typedef {object} LocalExtra
 * @property {() => Date} now 今の時刻（テストでは options.now の時計）
 * @property {(from?: string, to?: string) => Promise<ShiftFull[]>} listShifts 日付の範囲（両端をふくむ）。日付・開始の順。引数なしは全部
 * @property {() => Promise<Me>} getMe
 * @property {(role: string) => Promise<void>} setTrialRole 役を切りかえる。えらんだ名前は外れる
 * @property {() => Promise<{ staffId: string, mine: boolean }[]>} listClaims
 * @property {(staffId: string) => Promise<void>} claimStaff
 * @property {(staffId: string) => Promise<void>} releaseStaff
 * @property {(id: string) => Promise<void>} deleteShift
 * @property {(id: string, status: string) => Promise<void>} setShiftStatus
 * @property {(id: string, start: string, end: string) => Promise<void>} setShiftTime
 * @property {() => Promise<Period[]>} listPeriods
 * @property {(p: { id?: string, start: string, end: string, deadline: string }) => Promise<void>} putPeriod
 * @property {(id: string, deadline: string) => Promise<void>} setPeriodDeadline
 * @property {(id: string) => Promise<void>} deletePeriod
 * @property {(from: string, to: string) => Promise<Required>} getRequired
 * @property {(weekday: number, required: number) => Promise<void>} putWeekdayRequired
 * @property {(date: string, required: number) => Promise<void>} putDateRequired
 * @property {(date: string) => Promise<void>} deleteDateRequired
 */

/** 断る文（rules.js の REASONS のほか）。 */
const TEXT = {
  step: "時間は30分きざみで入れてください（例: 09:00、09:30）",
  order: "終わりの時間は、始まりより後にしてください（24時までは、終了に 00:00）",
  noDate: "日付と時間を入れてください",
  shape: "入れた値の形がちがいます",
  noShift: "そのシフトは、ありません",
  noPeriod: "その期間は、ありません",
  badRole: "役は manager か member です",
  cannotClaim: "その名前は、えらべません。店長に聞いてください",
  alreadyClaimed: "もう自分の名前をえらんでいます",
  notClaimed: "その名前は、まだえらばれていません",
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Storage から JSON を読む。無ければ fallback を返す。
 * @param {Storage} storage
 * @param {string} name
 * @param {any} fallback
 * @returns {any}
 */
function readJson(storage, name, fallback) {
  const text = storage.getItem(name);
  return text === null ? fallback : JSON.parse(text);
}

/**
 * 保存した行を、今の形にする。前のアプリの行（status・edited が無い）は active・false。
 * 古い行は検査しない（重なり・30分きざみでない・終了が前でも、そのまま出す）。
 * @param {any} r
 * @returns {ShiftFull}
 */
function toFull(r) {
  return {
    id: r.id,
    staffId: r.staffId,
    date: r.date,
    start: r.start,
    end: r.end,
    status: r.status === "cut" ? "cut" : "active",
    edited: r.edited === true,
  };
}

/**
 * 日付・開始・id の順にくらべる。古い行で値が無くても例外にしない。
 * @param {ShiftFull} a
 * @param {ShiftFull} b
 * @returns {number}
 */
function byDateStart(a, b) {
  const ka = [String(a.date ?? ""), String(a.start ?? ""), String(a.id ?? "")];
  const kb = [String(b.date ?? ""), String(b.start ?? ""), String(b.id ?? "")];
  for (let i = 0; i < ka.length; i += 1) {
    if (ka[i] < kb[i]) return -1;
    if (ka[i] > kb[i]) return 1;
  }
  return 0;
}

/**
 * 時間の形を見る。よければ ""。SQL の shifts_time_format・shifts_time_order と同じ。
 * @param {string} start
 * @param {string} end
 * @returns {string}
 */
function timeProblem(start, end) {
  if (isTimeOk(start, false) === false || isTimeOk(end, true) === false) return TEXT.step;
  if (start >= end) return TEXT.order;
  return "";
}

/**
 * 必要な人数の形か（0〜99 の整数）。SQL の check と同じ。
 * @param {unknown} n
 * @returns {boolean}
 */
function isRequiredOk(n) {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 99;
}

/**
 * 決まりの答えが ok でなければ、その文で投げる。
 * @param {{ ok: boolean, reason: string }} verdict
 */
function check(verdict) {
  if (verdict.ok === false) throw new Error(verdict.reason);
}

/**
 * Storage に保存するバックエンドをつくる。キーには prefix がつく。
 * @param {Storage} storage localStorage など
 * @param {string} [prefix] キーの先頭につける文字列
 * @param {{ now?: () => Date }} [options] now はテスト用の時計
 * @returns {Omit<Backend, "listShifts"> & LocalExtra}
 */
export function createLocalBackend(storage, prefix = "shift-privacy:", options = {}) {
  // workspace と staff は 1 つのキーにまとめる。
  // こうすると replaceAll が setItem 1 回で済み、途中で失敗しても半端にならない。
  const keyCore = `${prefix}core`;
  const keyShifts = `${prefix}shifts`;
  // 役・えらんだ名前・期間・人数。core とは別なので、replaceAll で消えない。
  const keyExtra = `${prefix}extra`;
  const clock = options.now ?? (() => new Date());

  /**
   * workspace と staff をまとめて読む。
   * @returns {{ workspace: import("./store.js").Workspace | null, staff: import("./store.js").StaffRow[] }}
   */
  function readCore() {
    return readJson(storage, keyCore, { workspace: null, staff: [] });
  }

  /** @returns {any[]} 保存したままのシフトの行 */
  function readShifts() {
    return readJson(storage, keyShifts, []);
  }

  /**
   * 役・期間・人数を読む。足りない値は既定（役は店長、名前は無し、期間は無し、人数は全部1）。
   * @returns {Extra}
   */
  function readExtra() {
    const saved = readJson(storage, keyExtra, {}) ?? {};
    const required = saved.required ?? {};
    const weekdays = [1, 1, 1, 1, 1, 1, 1];
    if (Array.isArray(required.weekdays)) {
      for (let i = 0; i < 7; i += 1) {
        if (typeof required.weekdays[i] === "number") weekdays[i] = required.weekdays[i];
      }
    }
    return {
      role: saved.role === "member" ? "member" : "manager",
      myStaffId: typeof saved.myStaffId === "string" ? saved.myStaffId : null,
      periods: Array.isArray(saved.periods) ? saved.periods : [],
      required: { weekdays, dates: Array.isArray(required.dates) ? required.dates : [] },
    };
  }

  /** @param {string} name @param {unknown} value */
  function write(name, value) {
    storage.setItem(name, JSON.stringify(value));
  }

  /** @param {Extra} extra */
  function meOf(extra) {
    return { role: extra.role, staffId: extra.myStaffId };
  }

  /** 日本の今日（options.now の時計で）。 */
  function today() {
    return todayJst(clock());
  }

  /**
   * id の行の場所。無ければ投げる。
   * @param {any[]} rows
   * @param {string} id
   * @returns {number}
   */
  function indexOfShift(rows, id) {
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) throw new Error(TEXT.noShift);
    return index;
  }

  /** 店長でなければ投げる。 */
  function requireManager() {
    check(managerOnly(meOf(readExtra())));
  }

  return {
    now() {
      return clock();
    },
    async getWorkspace() {
      return readCore().workspace;
    },
    async putWorkspace(w) {
      write(keyCore, { ...readCore(), workspace: w });
    },
    async listStaff() {
      return readCore().staff;
    },
    async putStaff(rows) {
      const core = readCore();
      for (const row of rows) {
        const index = core.staff.findIndex((s) => s.id === row.id);
        if (index >= 0) {
          core.staff[index] = row;
        } else {
          core.staff.push(row);
        }
      }
      write(keyCore, core);
    },
    /**
     * @param {string} [from] はじめの日（ふくむ）
     * @param {string} [to] おわりの日（ふくむ）
     */
    async listShifts(from, to) {
      const rows = readShifts().map(toFull);
      const picked = rows.filter((r) => {
        if (from !== undefined && !(r.date >= from)) return false;
        if (to !== undefined && !(r.date <= to)) return false;
        return true;
      });
      return picked.sort(byDateStart);
    },
    async putShift(row) {
      // 足すだけ。サーバーの insert と同じ決まりで断る。
      if (typeof row.date !== "string" || DATE_RE.test(row.date) === false) throw new Error(TEXT.noDate);
      const problem = timeProblem(row.start, row.end);
      if (problem !== "") throw new Error(problem);
      const extra = readExtra();
      const saved = readShifts();
      const all = saved.map(toFull);
      const dayRows = all.filter((r) => r.staffId === row.staffId && r.date === row.date);
      check(canAddShift(meOf(extra), row, extra.periods, today(), dayRows));
      // 一意の索引（同じ人・日・時間）と主キー。店長が外した同じシフトを足すときも、ここで断る（戻すのは setShiftStatus）。
      for (const r of all) {
        if (r.id === row.id) throw new Error(REASONS.duplicate);
        if (r.staffId === row.staffId && r.date === row.date && r.start === row.start && r.end === row.end) {
          throw new Error(REASONS.duplicate);
        }
      }
      saved.push({
        id: row.id,
        staffId: row.staffId,
        date: row.date,
        start: row.start,
        end: row.end,
        status: "active",
        edited: false,
      });
      write(keyShifts, saved);
    },
    async replaceAll(w, rows) {
      write(keyCore, { workspace: w, staff: rows });
    },
    async getMe() {
      const extra = readExtra();
      return { role: extra.role, staffId: extra.myStaffId, trial: true };
    },
    async setTrialRole(role) {
      if (role !== "manager" && role !== "member") throw new Error(TEXT.badRole);
      // どちらに切りかえても名前を外す。名前をえらぶ所を、切りかえるたびに練習できる。
      write(keyExtra, { ...readExtra(), role, myStaffId: null });
    },
    async listClaims() {
      // 端末が1つなので、返すのは自分の分だけ。
      const extra = readExtra();
      return extra.myStaffId === null ? [] : [{ staffId: extra.myStaffId, mine: true }];
    },
    async claimStaff(staffId) {
      const extra = readExtra();
      if (readCore().staff.some((s) => s.id === staffId) === false) throw new Error(TEXT.cannotClaim);
      if (extra.myStaffId !== null) throw new Error(TEXT.alreadyClaimed);
      write(keyExtra, { ...extra, myStaffId: staffId });
    },
    async releaseStaff(staffId) {
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      if (readCore().staff.some((s) => s.id === staffId) === false) throw new Error(REASONS.managerOnly);
      if (extra.myStaffId !== staffId) throw new Error(TEXT.notClaimed);
      write(keyExtra, { ...extra, myStaffId: null });
    },
    async deleteShift(id) {
      const extra = readExtra();
      const saved = readShifts();
      const index = indexOfShift(saved, id);
      check(canChangeShift(meOf(extra), toFull(saved[index]), extra.periods, today()));
      saved.splice(index, 1);
      write(keyShifts, saved);
    },
    async setShiftStatus(id, status) {
      requireManager();
      if (status !== "active" && status !== "cut") throw new Error(TEXT.shape);
      const saved = readShifts();
      const index = indexOfShift(saved, id);
      saved[index] = { ...toFull(saved[index]), status };
      write(keyShifts, saved);
    },
    async setShiftTime(id, start, end) {
      requireManager();
      const problem = timeProblem(start, end);
      if (problem !== "") throw new Error(problem);
      const saved = readShifts();
      const index = indexOfShift(saved, id);
      const current = toFull(saved[index]);
      for (const r of saved.map(toFull)) {
        if (r.id !== id && r.staffId === current.staffId && r.date === current.date && r.start === start && r.end === end) {
          throw new Error(REASONS.duplicate);
        }
      }
      // 店長が時間を変えた印。false に戻ることはない。
      saved[index] = { ...current, start, end, edited: true };
      write(keyShifts, saved);
    },
    async listPeriods() {
      const periods = readExtra().periods.map((p) => ({ id: p.id, start: p.start, end: p.end, deadline: p.deadline }));
      return periods.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    },
    async putPeriod(p) {
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      const problem = periodProblem(extra.periods, p);
      if (problem !== "") throw new Error(problem);
      const id = typeof p.id === "string" && p.id !== "" ? p.id : crypto.randomUUID();
      extra.periods.push({ id, start: p.start, end: p.end, deadline: p.deadline });
      write(keyExtra, extra);
    },
    async setPeriodDeadline(id, deadline) {
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      const index = extra.periods.findIndex((p) => p.id === id);
      if (index < 0) throw new Error(TEXT.noPeriod);
      const next = { ...extra.periods[index], deadline };
      const problem = periodProblem(extra.periods, next, id);
      if (problem !== "") throw new Error(problem);
      extra.periods[index] = next;
      write(keyExtra, extra);
    },
    async deletePeriod(id) {
      // 期間を消しても、シフトは消えない。
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      const index = extra.periods.findIndex((p) => p.id === id);
      if (index < 0) throw new Error(TEXT.noPeriod);
      extra.periods.splice(index, 1);
      write(keyExtra, extra);
    },
    async getRequired(from, to) {
      const required = readExtra().required;
      const dates = required.dates
        .filter((d) => d.date >= from && d.date <= to)
        .map((d) => ({ date: d.date, required: d.required }))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      return { weekdays: required.weekdays.slice(), dates };
    },
    async putWeekdayRequired(weekday, required) {
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      if (Number.isInteger(weekday) === false || weekday < 0 || weekday > 6) throw new Error(TEXT.shape);
      if (isRequiredOk(required) === false) throw new Error(TEXT.shape);
      extra.required.weekdays[weekday] = required;
      write(keyExtra, extra);
    },
    async putDateRequired(date, required) {
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      if (typeof date !== "string" || DATE_RE.test(date) === false) throw new Error(TEXT.shape);
      if (isRequiredOk(required) === false) throw new Error(TEXT.shape);
      const dates = extra.required.dates.filter((d) => d.date !== date);
      dates.push({ date, required });
      extra.required.dates = dates;
      write(keyExtra, extra);
    },
    async deleteDateRequired(date) {
      // 「戻す」は何度押してもよいので、無くても投げない。
      const extra = readExtra();
      check(managerOnly(meOf(extra)));
      extra.required.dates = extra.required.dates.filter((d) => d.date !== date);
      write(keyExtra, extra);
    },
  };
}
