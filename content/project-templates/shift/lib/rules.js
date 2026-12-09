// @ts-check
// シフトの決まりと計算。import なし。
// 本番では同じ決まりを SQL（RLS と private の関数）が守る。ここはお試しモードと、親切なメッセージのため。
// 日付は "YYYY-MM-DD"、時間は "HH:MM"（30分きざみ。終了だけ "24:00" もある）。
// 日付の計算は Date.UTC で行い、端末のタイムゾーンに左右されないようにする。

/**
 * 受付の期間。この期間の日は、しめきりの日の終わり（日本時間）まで入れられる。
 * @typedef {{ id: string, start: string, end: string, deadline: string }} Period
 */

/**
 * 今の人。staffId は、えらんだ自分の名前（まだなら null）。
 * @typedef {{ role: "manager" | "member", staffId: string | null }} Me
 */

/**
 * 決まりで見るシフトの行。
 * @typedef {{ staffId: string, date: string, start?: string, end?: string, status: "active" | "cut", edited: boolean }} RuleRow
 */

/**
 * 必要な人数。weekdays は 0（日曜）〜6（土曜）。dates はその日だけの数（曜日より優先）。
 * @typedef {{ weekdays: number[], dates: { date: string, required: number }[] }} Required
 */

/**
 * 決まりの答え。ok のとき reason は ""。
 * @typedef {{ ok: boolean, reason: string }} Verdict
 */

/** 断る理由の文（設計書 §5 の表と同じ）。 */
export const REASONS = Object.freeze({
  managerOnly: "これは店長だけができます",
  noName: "先に、自分の名前をえらんでください",
  notMine: "自分のシフトではありません",
  past: "過ぎた日は、入れられません",
  noPeriod: "受付の期間ではありません",
  pastDeadline: "しめきりを過ぎています",
  dayLocked: "この日は、店長が決めています",
  editedCancel: "店長が時間を変えたシフトは、取り消せません。店長に言ってください",
  duplicate: "同じシフトが、もう入っています",
  dayFull: "1日に入れられるのは4つまでです",
});

/** 1日に入れられる行の数（cut もふくむ）。SQL の day_rows と同じ。 */
const MAX_ROWS_PER_DAY = 4;
/** 期間の長さの上限（日）。SQL の shift_periods_range と同じ。 */
const MAX_PERIOD_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = /** @type {const} */ (["日", "月", "火", "水", "木", "金", "土"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const START_RE = /^([01]\d|2[0-3]):(00|30)$/;
const END_RE = /^(([01]\d|2[0-3]):(00|30)|24:00)$/;

/** @type {Verdict} */
const OK = Object.freeze({ ok: true, reason: "" });

/**
 * @param {string} reason
 * @returns {Verdict}
 */
function no(reason) {
  return { ok: false, reason };
}

/**
 * "YYYY-MM-DD" を UTC の 0 時のミリ秒にする。
 * @param {string} date
 * @returns {number}
 */
function toUtcMs(date) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return Date.UTC(y, m - 1, d);
}

/**
 * UTC のミリ秒を "YYYY-MM-DD" にする。
 * @param {number} ms
 * @returns {string}
 */
function fromUtcMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * 日本の今日。
 * @param {Date} [now]
 * @returns {string}
 */
export function todayJst(now = new Date()) {
  return fromUtcMs(now.getTime() + JST_OFFSET_MS);
}

/**
 * その日の曜日。
 * @param {string} date
 * @returns {"日" | "月" | "火" | "水" | "木" | "金" | "土"}
 */
export function weekdayOf(date) {
  return WEEKDAYS[new Date(toUtcMs(date)).getUTCDay()];
}

/**
 * start から end までの日（両端をふくむ）。end が前なら []。
 * @param {string} start
 * @param {string} end
 * @returns {string[]}
 */
export function daysBetween(start, end) {
  /** @type {string[]} */
  const days = [];
  const last = toUtcMs(end);
  for (let ms = toUtcMs(start); ms <= last; ms += DAY_MS) {
    days.push(fromUtcMs(ms));
  }
  return days;
}

/**
 * 30分きざみの時間か。isEnd のときだけ "24:00" も通す。SQL の shifts_time_format と同じ。
 * @param {string} time
 * @param {boolean} isEnd
 * @returns {boolean}
 */
export function isTimeOk(time, isEnd) {
  if (typeof time !== "string") return false;
  return (isEnd ? END_RE : START_RE).test(time);
}

/**
 * その日をふくむ期間。無ければ null。
 * @param {Period[]} periods
 * @param {string} date
 * @returns {Period | null}
 */
export function periodOf(periods, date) {
  for (const period of periods) {
    if (period.start <= date && date <= period.end) return period;
  }
  return null;
}

/**
 * スタッフがその日を入れられるか。SQL の entry_open と同じ3つの条件。
 * @param {Period[]} periods
 * @param {string} date
 * @param {string} today 日本の今日
 * @returns {boolean}
 */
export function isEntryOpen(periods, date, today) {
  if (date < today) return false;
  const period = periodOf(periods, date);
  if (period === null) return false;
  return today <= period.deadline;
}

/**
 * 店長だけの操作か。
 * @param {Me} me
 * @returns {Verdict}
 */
export function managerOnly(me) {
  return me.role === "manager" ? OK : no(REASONS.managerOnly);
}

/**
 * スタッフが、その日の自分の行に触れるか（§5 の表の 2〜5）。
 * @param {Me} me
 * @param {{ staffId: string, date: string }} row
 * @param {Period[]} periods
 * @param {string} today
 * @returns {string} 断る理由。よければ ""。
 */
function memberEntryProblem(me, row, periods, today) {
  if (me.staffId === null) return REASONS.noName;
  if (row.staffId !== me.staffId) return REASONS.notMine;
  if (row.date < today) return REASONS.past;
  const period = periodOf(periods, row.date);
  if (period === null) return REASONS.noPeriod;
  if (today > period.deadline) return REASONS.pastDeadline;
  return "";
}

/**
 * 行を取り消せるか（delete）。SQL の can_change_shift と同じ。店長はいつでもよい。
 * @param {Me} me
 * @param {RuleRow} row
 * @param {Period[]} periods
 * @param {string} today 日本の今日
 * @returns {Verdict}
 */
export function canChangeShift(me, row, periods, today) {
  if (me.role === "manager") return OK;
  const problem = memberEntryProblem(me, row, periods, today);
  if (problem !== "") return no(problem);
  if (row.edited === true) return no(REASONS.editedCancel);
  if (row.status === "cut") return no(REASONS.dayLocked);
  return OK;
}

/**
 * 行を足せるか（insert）。canChangeShift に、店長が手を入れた日・同じシフト・1日4つまで、を足したもの。
 * 店長は「同じシフト」と「4つまで」だけを受ける。外した同じシフトを店長が足すのは「戻す」なので通す。
 * @param {Me} me
 * @param {{ staffId: string, date: string, start: string, end: string }} row 足したい行
 * @param {Period[]} periods
 * @param {string} today 日本の今日
 * @param {RuleRow[]} dayRows その人のその日の行（cut もふくむ）
 * @returns {Verdict}
 */
export function canAddShift(me, row, periods, today, dayRows) {
  /** @type {RuleRow[]} */
  const mine = [];
  for (const r of dayRows) {
    if (r.staffId === row.staffId && r.date === row.date) mine.push(r);
  }
  const isManager = me.role === "manager";
  if (isManager === false) {
    const problem = memberEntryProblem(me, row, periods, today);
    if (problem !== "") return no(problem);
    for (const r of mine) {
      if (r.status === "cut" || r.edited === true) return no(REASONS.dayLocked);
    }
  }
  for (const r of mine) {
    if (r.start === row.start && r.end === row.end) {
      if (isManager && r.status === "cut") return OK;
      return no(REASONS.duplicate);
    }
  }
  if (mine.length >= MAX_ROWS_PER_DAY) return no(REASONS.dayFull);
  return OK;
}

/**
 * その日に必要な人数。日の上書きがあればそれ、無ければ曜日の数、それも無ければ1。
 * 必要な人数の決め方を変えるときは、ここだけ変える。
 * @param {Required} required
 * @param {string} date
 * @returns {number}
 */
export function requiredFor(required, date) {
  for (const d of required.dates) {
    if (d.date === date) return d.required;
  }
  const n = required.weekdays[new Date(toUtcMs(date)).getUTCDay()];
  return typeof n === "number" ? n : 1;
}

/**
 * 期間の日ごとの、必要な人数・いる人数・差。count は active の行がある人の数（同じ人は1人）。
 * @param {Period} period
 * @param {{ staffId: string, date: string, status?: string }[]} shifts
 * @param {Required} required
 * @returns {{ date: string, required: number, count: number, diff: number }[]}
 */
export function summarizeDays(period, shifts, required) {
  /** @type {Map<string, Set<string>>} */
  const people = new Map();
  for (const s of shifts) {
    if (s.status === "cut") continue;
    let set = people.get(s.date);
    if (set === undefined) {
      set = new Set();
      people.set(s.date, set);
    }
    set.add(s.staffId);
  }
  return daysBetween(period.start, period.end).map((date) => {
    const need = requiredFor(required, date);
    const set = people.get(date);
    const count = set === undefined ? 0 : set.size;
    return { date, required: need, count, diff: count - need };
  });
}

/**
 * 新しい期間（またはしめきりを変える期間）に問題があれば、その文。よければ ""。
 * @param {Period[]} periods 今ある期間
 * @param {{ start: string, end: string, deadline: string }} p
 * @param {string} [ignoreId] 重なりを見ない期間の id（自分自身）
 * @returns {string}
 */
export function periodProblem(periods, p, ignoreId) {
  if (DATE_RE.test(p.start) === false || DATE_RE.test(p.end) === false || DATE_RE.test(p.deadline) === false) {
    return "はじめ・おわり・しめきりを入れてください";
  }
  if (p.end < p.start) return "おわりは、はじめと同じ日か後にしてください";
  if ((toUtcMs(p.end) - toUtcMs(p.start)) / DAY_MS + 1 > MAX_PERIOD_DAYS) return "期間は31日までにしてください";
  for (const other of periods) {
    if (ignoreId !== undefined && other.id === ignoreId) continue;
    if (other.start <= p.end && p.start <= other.end) return "ほかの期間と重なっています";
  }
  return "";
}
