import { todayJst } from "../../templates/shift-privacy/rules.js";

// シフトの権限のケース表。同じ表を3つの実行先に流し、「通す・断る」が同じかをくらべる（文はくらべない）。
//   1. memory-backend（rules.js と local-backend の決まり）
//   2. supabase-backend + fake-supabase（ブラウザのテストで使う偽物）
//   3. 本物の schema.sql（PGlite）
// 決まりを3か所に書いているので、ずれを見つけるためのもの。正は本物の SQL。
// 日付はどれも「日本の今日」からの日数。今日は、この表を読みこんだときに1回だけ決める。

export type Actor = "manager" | "staffA" | "staffB";
export type Op = "add" | "cancel" | "cut" | "time" | "period" | "required";

export type SetupPeriod = { startOffset: number; endOffset: number; deadlineOffset: number };
export type SetupRow = {
  staff: "A" | "B";
  dayOffset: number;
  start: string;
  end: string;
  status: "active" | "cut";
  edited: boolean;
};
export type Setup = { periods: SetupPeriod[]; rows: SetupRow[] };

/**
 * 何に対して操作するか。
 * - add: staff・dayOffset・start・end の行を足す（start / end を書かなければ 09:00〜17:00）。
 * - cancel / cut / time: setup.rows のうち、staff と dayOffset が同じ最初の行。
 *   time のときだけ、start / end は新しい時間。
 * - period: dayOffset から endOffset までの期間（しめきりは deadlineOffset）を足す。
 * - required: dayOffset の日の必要な人数を 2 にする。
 */
export type Target = {
  staff: "A" | "B";
  dayOffset: number;
  start?: string;
  end?: string;
  endOffset?: number;
  deadlineOffset?: number;
};

export type PermissionCase = {
  name: string;
  actor: Actor;
  op: Op;
  setup: Setup;
  target: Target;
  expect: "allow" | "deny";
};

/** 実行のはじめに1回だけ決める今の時刻と、日本の今日。 */
export const NOW: Date = new Date();
export const TODAY: string = todayJst(NOW);

/** 今日から offset 日あとの "YYYY-MM-DD"。 */
export function dayFrom(offset: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/**
 * ふだんの期間。
 * - 受付中: 3日前〜13日後、しめきりは5日後（過去の日・今日・未来の日をふくむ）。
 * - しめきり後: 20日後〜26日後、しめきりはきのう。
 * 14〜19日後と27日後より先は、どの期間にも入っていない。
 */
export const OPEN: SetupPeriod = { startOffset: -3, endOffset: 13, deadlineOffset: 5 };
export const CLOSED: SetupPeriod = { startOffset: 20, endOffset: 26, deadlineOffset: -1 };
export const PERIODS: SetupPeriod[] = [OPEN, CLOSED];

const IN = 2; // 受付中の期間の、未来の日
const OUTSIDE = 15; // どの期間にも入っていない日
const LATE = 22; // しめきりを過ぎた期間の日
const PAST = -1; // 受付中の期間の、きのう

function row(
  staff: "A" | "B",
  dayOffset: number,
  start = "09:00",
  end = "17:00",
  status: "active" | "cut" = "active",
  edited = false,
): SetupRow {
  return { staff, dayOffset, start, end, status, edited };
}

function setup(rows: SetupRow[] = [], periods: SetupPeriod[] = PERIODS): Setup {
  return { periods, rows };
}

const FOUR_A = [
  row("A", IN, "09:00", "10:00"),
  row("A", IN, "10:00", "11:00"),
  row("A", IN, "11:00", "12:00"),
  row("A", IN, "12:00", "13:00"),
];

export const CASES: PermissionCase[] = [
  // ---- 足す（add）: 店長 ----
  { name: "店長は受付中の日に、Aのシフトを足せる", actor: "manager", op: "add", setup: setup(), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "店長は期間の外の日にも足せる", actor: "manager", op: "add", setup: setup(), target: { staff: "A", dayOffset: OUTSIDE }, expect: "allow" },
  { name: "店長はしめきりのあとでも足せる", actor: "manager", op: "add", setup: setup(), target: { staff: "B", dayOffset: LATE }, expect: "allow" },
  { name: "店長は過ぎた日にも足せる", actor: "manager", op: "add", setup: setup(), target: { staff: "A", dayOffset: PAST }, expect: "allow" },
  { name: "店長は期間が1つも無くても足せる", actor: "manager", op: "add", setup: setup([], []), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "店長は外した日にも、ちがう時間なら足せる", actor: "manager", op: "add", setup: setup([row("A", IN, "09:00", "17:00", "cut")]), target: { staff: "A", dayOffset: IN, start: "18:00", end: "20:00" }, expect: "allow" },
  { name: "店長でも同じシフトは足せない", actor: "manager", op: "add", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "店長でも外した同じシフトを足し直すことはできない（戻すのは状態の変更）", actor: "manager", op: "add", setup: setup([row("A", IN, "09:00", "17:00", "cut")]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "店長でも1日に5つめは足せない", actor: "manager", op: "add", setup: setup(FOUR_A), target: { staff: "A", dayOffset: IN, start: "13:00", end: "14:00" }, expect: "deny" },

  // ---- 足す（add）: スタッフ ----
  { name: "スタッフAは受付中の日に、自分のシフトを足せる", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "スタッフAは今日（期間の中・しめきり前）に足せる", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: 0 }, expect: "allow" },
  { name: "スタッフAは期間の最後の日に足せる", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: OPEN.endOffset }, expect: "allow" },
  { name: "スタッフAは、しめきりが今日なら足せる", actor: "staffA", op: "add", setup: setup([], [{ startOffset: 1, endOffset: 7, deadlineOffset: 0 }]), target: { staff: "A", dayOffset: 3 }, expect: "allow" },
  { name: "スタッフAはBのシフトを足せない", actor: "staffA", op: "add", setup: setup(), target: { staff: "B", dayOffset: IN }, expect: "deny" },
  { name: "スタッフBはAのシフトを足せない", actor: "staffB", op: "add", setup: setup(), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフAは期間の外の日に足せない", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: OUTSIDE }, expect: "deny" },
  { name: "スタッフAは期間が1つも無いと足せない", actor: "staffA", op: "add", setup: setup([], []), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフAはしめきりのあとに足せない", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: LATE }, expect: "deny" },
  { name: "スタッフAは期間の中でも、過ぎた日には足せない", actor: "staffA", op: "add", setup: setup(), target: { staff: "A", dayOffset: PAST }, expect: "deny" },
  { name: "スタッフAは店長が外した日に、ちがう時間でも足せない", actor: "staffA", op: "add", setup: setup([row("A", IN, "09:00", "17:00", "cut")]), target: { staff: "A", dayOffset: IN, start: "18:00", end: "20:00" }, expect: "deny" },
  { name: "スタッフAは店長が時間を変えた日に足せない", actor: "staffA", op: "add", setup: setup([row("A", IN, "10:00", "12:00", "active", true)]), target: { staff: "A", dayOffset: IN, start: "18:00", end: "20:00" }, expect: "deny" },
  { name: "店長が手を入れたのが別の日なら、スタッフAは足せる", actor: "staffA", op: "add", setup: setup([row("A", IN + 1, "09:00", "17:00", "cut")]), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "Aの日が外されていても、スタッフBは自分のシフトを足せる", actor: "staffB", op: "add", setup: setup([row("A", IN, "09:00", "17:00", "cut")]), target: { staff: "B", dayOffset: IN }, expect: "allow" },
  { name: "スタッフAは同じシフトを2回足せない", actor: "staffA", op: "add", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフAは時間が重なるだけのシフトなら足せる", actor: "staffA", op: "add", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN, start: "10:00", end: "12:00" }, expect: "allow" },
  { name: "スタッフAは1日に4つめまで足せる", actor: "staffA", op: "add", setup: setup(FOUR_A.slice(0, 3)), target: { staff: "A", dayOffset: IN, start: "13:00", end: "14:00" }, expect: "allow" },
  { name: "スタッフAは1日に5つめを足せない", actor: "staffA", op: "add", setup: setup(FOUR_A), target: { staff: "A", dayOffset: IN, start: "13:00", end: "14:00" }, expect: "deny" },

  // ---- 取り消す（cancel） ----
  { name: "スタッフAは受付中の自分のシフトを取り消せる", actor: "staffA", op: "cancel", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "スタッフBは受付中の自分のシフトを取り消せる", actor: "staffB", op: "cancel", setup: setup([row("B", IN)]), target: { staff: "B", dayOffset: IN }, expect: "allow" },
  { name: "スタッフAはBのシフトを取り消せない", actor: "staffA", op: "cancel", setup: setup([row("B", IN)]), target: { staff: "B", dayOffset: IN }, expect: "deny" },
  { name: "スタッフAはしめきりのあとに取り消せない", actor: "staffA", op: "cancel", setup: setup([row("A", LATE)]), target: { staff: "A", dayOffset: LATE }, expect: "deny" },
  { name: "スタッフAは期間の外の日のシフトを取り消せない", actor: "staffA", op: "cancel", setup: setup([row("A", OUTSIDE)]), target: { staff: "A", dayOffset: OUTSIDE }, expect: "deny" },
  { name: "スタッフAは過ぎた日のシフトを取り消せない", actor: "staffA", op: "cancel", setup: setup([row("A", PAST)]), target: { staff: "A", dayOffset: PAST }, expect: "deny" },
  { name: "スタッフAは店長が時間を変えたシフトを取り消せない（edited）", actor: "staffA", op: "cancel", setup: setup([row("A", IN, "10:00", "12:00", "active", true)]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフAは店長が外したシフトを取り消せない", actor: "staffA", op: "cancel", setup: setup([row("A", IN, "09:00", "17:00", "cut")]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "同じ日に時間を変えられた行があっても、ふつうの自分の行は取り消せる", actor: "staffA", op: "cancel", setup: setup([row("A", IN, "09:00", "10:00"), row("A", IN, "13:00", "15:00", "active", true)]), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "店長は過ぎた日の、時間を変えたシフトも取り消せる", actor: "manager", op: "cancel", setup: setup([row("A", PAST, "10:00", "12:00", "active", true)]), target: { staff: "A", dayOffset: PAST }, expect: "allow" },
  { name: "店長はしめきりのあとの、外したシフトも取り消せる", actor: "manager", op: "cancel", setup: setup([row("B", LATE, "09:00", "17:00", "cut")]), target: { staff: "B", dayOffset: LATE }, expect: "allow" },

  // ---- 外す（cut）: 店長だけ ----
  { name: "店長は受付中のシフトを外せる", actor: "manager", op: "cut", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "店長は過ぎた日のシフトも外せる", actor: "manager", op: "cut", setup: setup([row("A", PAST)]), target: { staff: "A", dayOffset: PAST }, expect: "allow" },
  { name: "スタッフAは自分のシフトを外せない", actor: "staffA", op: "cut", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフBはAのシフトを外せない", actor: "staffB", op: "cut", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN }, expect: "deny" },

  // ---- 時間を変える（time）: 店長だけ ----
  { name: "店長は受付中のシフトの時間を変えられる", actor: "manager", op: "time", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN, start: "10:00", end: "12:00" }, expect: "allow" },
  { name: "店長はしめきりのあとでも時間を変えられる", actor: "manager", op: "time", setup: setup([row("B", LATE)]), target: { staff: "B", dayOffset: LATE, start: "10:00", end: "24:00" }, expect: "allow" },
  { name: "店長でも、同じ日の別の行と同じ時間にはできない", actor: "manager", op: "time", setup: setup([row("A", IN), row("A", IN, "18:00", "20:00")]), target: { staff: "A", dayOffset: IN, start: "18:00", end: "20:00" }, expect: "deny" },
  { name: "スタッフAは自分のシフトの時間を変えられない", actor: "staffA", op: "time", setup: setup([row("A", IN)]), target: { staff: "A", dayOffset: IN, start: "10:00", end: "12:00" }, expect: "deny" },

  // ---- 期間（period）: 店長だけ ----
  { name: "店長は重ならない期間を作れる", actor: "manager", op: "period", setup: setup(), target: { staff: "A", dayOffset: 30, endOffset: 36, deadlineOffset: 28 }, expect: "allow" },
  { name: "店長は31日の期間を作れる", actor: "manager", op: "period", setup: setup(), target: { staff: "A", dayOffset: 30, endOffset: 60, deadlineOffset: 28 }, expect: "allow" },
  { name: "店長でも32日の期間は作れない", actor: "manager", op: "period", setup: setup(), target: { staff: "A", dayOffset: 30, endOffset: 61, deadlineOffset: 28 }, expect: "deny" },
  { name: "店長でもほかの期間と重なる期間は作れない", actor: "manager", op: "period", setup: setup(), target: { staff: "A", dayOffset: 10, endOffset: 16, deadlineOffset: 8 }, expect: "deny" },
  { name: "スタッフAは期間を作れない", actor: "staffA", op: "period", setup: setup(), target: { staff: "A", dayOffset: 30, endOffset: 36, deadlineOffset: 28 }, expect: "deny" },

  // ---- 必要な人数（required）: 店長だけ ----
  { name: "店長は日の必要な人数を決められる", actor: "manager", op: "required", setup: setup(), target: { staff: "A", dayOffset: IN }, expect: "allow" },
  { name: "スタッフAは必要な人数を決められない", actor: "staffA", op: "required", setup: setup(), target: { staff: "A", dayOffset: IN }, expect: "deny" },
  { name: "スタッフBは必要な人数を決められない", actor: "staffB", op: "required", setup: setup(), target: { staff: "B", dayOffset: OUTSIDE }, expect: "deny" },
];

/** cancel / cut / time のとき、操作する行（setup.rows の何番目か）。 */
export function targetRowIndex(c: PermissionCase): number {
  const index = c.setup.rows.findIndex((r) => r.staff === c.target.staff && r.dayOffset === c.target.dayOffset);
  if (index < 0) throw new Error(`ケース「${c.name}」: 操作する行が setup に無い`);
  return index;
}

/** add のときの時間。 */
export function addTimes(c: PermissionCase): { start: string; end: string } {
  return { start: c.target.start ?? "09:00", end: c.target.end ?? "17:00" };
}

/** period のときの期間。 */
export function periodOfTarget(c: PermissionCase): { start: string; end: string; deadline: string } {
  const t = c.target;
  if (t.endOffset === undefined || t.deadlineOffset === undefined) {
    throw new Error(`ケース「${c.name}」: period には endOffset と deadlineOffset が要る`);
  }
  return { start: dayFrom(t.dayOffset), end: dayFrom(t.endOffset), deadline: dayFrom(t.deadlineOffset) };
}

/** setup の edited の行を作るとき、まず入れておく仮の時間（店長が時間を変えて edited を立てる）。 */
export function tempTimes(index: number): { start: string; end: string } {
  const h = String(index).padStart(2, "0");
  return { start: `${h}:00`, end: `${h}:30` };
}

/** 操作を走らせて、通ったか断られたか。 */
export async function outcomeOf(run: () => Promise<unknown>): Promise<"allow" | "deny"> {
  try {
    await run();
    return "allow";
  } catch {
    return "deny";
  }
}
