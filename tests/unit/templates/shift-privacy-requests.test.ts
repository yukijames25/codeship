import { describe, expect, it } from "vitest";
import { createLocalBackend } from "../../../templates/shift-privacy/local-backend.js";
import { createMemoryBackend } from "../../../templates/shift-privacy/memory-backend.js";
import { REASONS } from "../../../templates/shift-privacy/rules.js";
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
  deletePeriod,
  deleteShift,
  getEntryStatus,
  getMe,
  listAllShifts,
  listDayBoard,
  listMyShifts,
  listPeriods,
  listStaffNames,
  releaseStaff,
  restoreShift,
  setDayRequired,
  setPeriodDeadline,
  setTrialRole,
  setWeekdayRequired,
  setupWorkspace,
} from "../../../templates/shift-privacy/store.js";

// 日本の今日は 2027-01-04（月）。
const NOW = () => new Date("2027-01-04T03:00:00Z");
const FAST = 1000;
const PASS = "ひみつの合言葉";
const PREFIX = "shift-privacy:";
const STEP = "時間は30分きざみで入れてください（例: 09:00、09:30）";
const ORDER = "終わりの時間は、始まりより後にしてください（24時までは、終了に 00:00）";
const PICK_PERIOD = "期間をえらんでください";
const NO_KEY = "鍵（key）を渡してください";
const NUMBER = "ひとケタか2ケタの数を入れてください";

type Backend = ReturnType<typeof createMemoryBackend>;

/** Map を使った偽物の Storage */
function fakeStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage;
  return { map, storage };
}

/** 店長で合言葉・さとう・たなか・期間（1/5〜1/18、しめきり 1/5）を作った memory-backend */
async function setup(now: () => Date = NOW) {
  const backend = createMemoryBackend({ now });
  const key = await setupWorkspace(backend, PASS, FAST);
  const sato = await addStaff(backend, key, "さとう");
  const tanaka = await addStaff(backend, key, "たなか");
  await addPeriod(backend, { start: "2027-01-05", end: "2027-01-18", deadline: "2027-01-05" });
  const periodId = (await listPeriods(backend))[0].id;
  return { backend, key, sato, tanaka, periodId };
}

/** スタッフ（名前は staffId）になる */
function asMember(backend: Backend, staffId: string | null) {
  backend.__setMe("member", staffId);
}

function asManager(backend: Backend, staffId: string | null = null) {
  backend.__setMe("manager", staffId);
}

describe("store: 期間", () => {
  it("listPeriods はまだ終わっていない期間をはじめの早い順、終わった期間を新しい順に並べ、label を付ける", async () => {
    const backend = createMemoryBackend({ now: NOW });
    await addPeriod(backend, { start: "2027-01-19", end: "2027-02-01", deadline: "2027-01-12" });
    await addPeriod(backend, { start: "2026-12-01", end: "2026-12-14", deadline: "2026-11-25" });
    await addPeriod(backend, { start: "2027-01-01", end: "2027-01-14", deadline: "2026-12-25" });
    await addPeriod(backend, { start: "2026-12-15", end: "2026-12-31", deadline: "2026-12-10" });
    const periods = await listPeriods(backend);
    expect(periods.map((p) => p.start)).toEqual(["2027-01-01", "2027-01-19", "2026-12-15", "2026-12-01"]);
    expect(periods[0]).toMatchObject({
      start: "2027-01-01",
      end: "2027-01-14",
      deadline: "2026-12-25",
      label: "1/1(金)〜1/14(木) しめきり 12/25",
    });
    expect(typeof periods[0].id).toBe("string");
  });

  it("addPeriod は形の悪い期間を先に断る", async () => {
    const { backend } = await setup();
    await expect(addPeriod(backend, { start: "", end: "2027-01-02", deadline: "2027-01-01" })).rejects.toThrow(
      "はじめ・おわり・しめきりを入れてください",
    );
    await expect(
      addPeriod(backend, { start: "2027-02-10", end: "2027-02-01", deadline: "2027-01-01" }),
    ).rejects.toThrow("おわりは、はじめと同じ日か後にしてください");
    await expect(
      addPeriod(backend, { start: "2027-02-01", end: "2027-03-15", deadline: "2027-01-01" }),
    ).rejects.toThrow("期間は31日までにしてください");
    await expect(
      addPeriod(backend, { start: "2027-01-10", end: "2027-01-20", deadline: "2027-01-01" }),
    ).rejects.toThrow("ほかの期間と重なっています");
  });

  it("setPeriodDeadline・deletePeriod は periodId が空・無いと「期間をえらんでください」", async () => {
    const { backend, periodId } = await setup();
    await expect(setPeriodDeadline(backend, "", "2027-01-10")).rejects.toThrow(PICK_PERIOD);
    await expect(deletePeriod(backend, "none")).rejects.toThrow(PICK_PERIOD);
    await setPeriodDeadline(backend, periodId, "2027-01-10");
    expect((await listPeriods(backend))[0].deadline).toBe("2027-01-10");
    await deletePeriod(backend, periodId);
    expect(await listPeriods(backend)).toEqual([]);
  });
});

describe("store: getEntryStatus", () => {
  it("スタッフでしめきり前は open: true と「1/5〜1/18 分は 1/5 まで」", async () => {
    const { backend, sato, periodId } = await setup();
    asMember(backend, sato.id);
    expect(await getEntryStatus(backend, periodId)).toEqual({
      deadline: "2027-01-05",
      open: true,
      text: "1/5〜1/18 分は 1/5 まで",
    });
  });

  it("しめきり後はスタッフ open: false「しめきりました」、店長は open: true", async () => {
    const { backend, sato, periodId } = await setup(() => new Date("2027-01-06T03:00:00Z"));
    asMember(backend, sato.id);
    expect(await getEntryStatus(backend, periodId)).toEqual({
      deadline: "2027-01-05",
      open: false,
      text: "しめきりました",
    });
    asManager(backend);
    expect((await getEntryStatus(backend, periodId)).open).toBe(true);
  });

  it("終わった期間は「この期間は、もう終わっています」", async () => {
    const { backend, sato, periodId } = await setup(() => new Date("2027-02-01T03:00:00Z"));
    asMember(backend, sato.id);
    expect(await getEntryStatus(backend, periodId)).toEqual({
      deadline: "2027-01-05",
      open: false,
      text: "この期間は、もう終わっています",
    });
  });

  it("periodId が空なら「期間をえらんでください」", async () => {
    const { backend } = await setup();
    await expect(getEntryStatus(backend, "")).rejects.toThrow(PICK_PERIOD);
  });
});

describe("store: わたしのシフト", () => {
  it("addMyShift と listMyShifts（日付・開始の順、label、note、canCancel）", async () => {
    const { backend, sato, periodId } = await setup();
    asMember(backend, sato.id);
    const first = await addMyShift(backend, periodId, { date: "2027-01-08", start: "13:00", end: "18:00" });
    expect(first).toMatchObject({ staffId: sato.id, date: "2027-01-08", start: "13:00", end: "18:00" });
    await addMyShift(backend, periodId, { date: "2027-01-05", start: "09:00", end: "17:00" });
    await addMyShift(backend, periodId, { date: "2027-01-09", start: "10:00", end: "15:00" });
    await addMyShift(backend, periodId, { date: "2027-01-12", start: "17:00", end: "00:00" });
    const before = await listMyShifts(backend, periodId);
    expect(before.map((s) => s.label)).toEqual([
      "1/5(火) 09:00〜17:00",
      "1/8(金) 13:00〜18:00",
      "1/9(土) 10:00〜15:00",
      "1/12(火) 17:00〜24:00",
    ]);
    expect(before.every((s) => s.note === "" && s.canCancel === true)).toBe(true);

    // 店長が外す・時間を変える
    asManager(backend);
    await cutShift(backend, before[1].id);
    await changeShiftTime(backend, before[2].id, { start: "10:00", end: "14:00" });
    asMember(backend, sato.id);
    const after = await listMyShifts(backend, periodId);
    expect(after.map((s) => [s.label, s.note, s.status, s.edited, s.canCancel])).toEqual([
      ["1/5(火) 09:00〜17:00", "", "active", false, true],
      ["1/8(金) 13:00〜18:00", "店長が外しました", "cut", false, false],
      ["1/9(土) 10:00〜14:00", "店長が時間を変えました", "active", true, false],
      ["1/12(火) 17:00〜24:00", "", "active", false, true],
    ]);
  });

  it("名前をえらんでいなければ listMyShifts は []", async () => {
    const { backend, periodId } = await setup();
    asMember(backend, null);
    expect(await listMyShifts(backend, periodId)).toEqual([]);
  });

  it("cancelMyShift で自分の行が消える", async () => {
    const { backend, sato, periodId } = await setup();
    asMember(backend, sato.id);
    const row = await addMyShift(backend, periodId, { date: "2027-01-06", start: "09:00", end: "12:00" });
    await expect(cancelMyShift(backend, "")).rejects.toThrow("シフトをえらんでください");
    await cancelMyShift(backend, row.id);
    expect(await listMyShifts(backend, periodId)).toEqual([]);
  });

  it("addMyShift の先の検査（期間・空・30分・順・期間外・名前・店長が手を入れた日・同じ・4つ）", async () => {
    const { backend, sato, periodId } = await setup();
    asMember(backend, sato.id);
    await expect(addMyShift(backend, "", { date: "2027-01-06", start: "09:00", end: "12:00" })).rejects.toThrow(
      PICK_PERIOD,
    );
    await expect(
      addMyShift(backend, "none", { date: "2027-01-06", start: "09:00", end: "12:00" }),
    ).rejects.toThrow(PICK_PERIOD);
    await expect(addMyShift(backend, periodId, { date: "", start: "09:00", end: "12:00" })).rejects.toThrow(
      "日付と時間を入れてください",
    );
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-06", start: "09:15", end: "12:00" }),
    ).rejects.toThrow(STEP);
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-06", start: "12:00", end: "09:00" }),
    ).rejects.toThrow(ORDER);
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-20", start: "09:00", end: "12:00" }),
    ).rejects.toThrow("表示している期間（1/5〜1/18）の日付を入れてください");

    asMember(backend, null);
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-06", start: "09:00", end: "12:00" }),
    ).rejects.toThrow(REASONS.noName);

    asMember(backend, sato.id);
    await addMyShift(backend, periodId, { date: "2027-01-06", start: "09:00", end: "12:00" });
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-06", start: "09:00", end: "12:00" }),
    ).rejects.toThrow(REASONS.duplicate);
    await addMyShift(backend, periodId, { date: "2027-01-06", start: "12:00", end: "13:00" });
    await addMyShift(backend, periodId, { date: "2027-01-06", start: "13:00", end: "14:00" });
    await addMyShift(backend, periodId, { date: "2027-01-06", start: "14:00", end: "15:00" });
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-06", start: "15:00", end: "16:00" }),
    ).rejects.toThrow(REASONS.dayFull);

    const row = await addMyShift(backend, periodId, { date: "2027-01-07", start: "09:00", end: "12:00" });
    asManager(backend);
    await cutShift(backend, row.id);
    asMember(backend, sato.id);
    await expect(
      addMyShift(backend, periodId, { date: "2027-01-07", start: "13:00", end: "15:00" }),
    ).rejects.toThrow(REASONS.dayLocked);
  });

  it("時計で先に断らない: now() が1年先でも、期間内の日の addMyShift は putShift まで届く", async () => {
    const { backend, sato, periodId } = await setup();
    asMember(backend, sato.id);
    const sent: unknown[] = [];
    const shifted: Backend = {
      ...backend,
      now: () => new Date("2028-01-04T03:00:00Z"),
      putShift: async (row) => {
        sent.push(row);
      },
    };
    await addMyShift(shifted, periodId, { date: "2027-01-06", start: "09:00", end: "12:00" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ staffId: sato.id, date: "2027-01-06", start: "09:00", end: "12:00" });
  });
});

describe("store: 店長のシフト", () => {
  it("cutShift した行と同じものを addShift すると、行は増えず active に戻る", async () => {
    const { backend, sato } = await setup();
    const row = await addShift(backend, { staffId: sato.id, date: "2027-01-06", start: "09:00", end: "17:00" });
    await cutShift(backend, row.id);
    expect((await backend.listShifts())[0].status).toBe("cut");
    const again = await addShift(backend, { staffId: sato.id, date: "2027-01-06", start: "09:00", end: "17:00" });
    expect(again.id).toBe(row.id);
    const rows = await backend.listShifts();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("active");
  });

  it("店長が addMyShift で自分のシフトを足すときも、addShift と同じに店長が手を入れた日で断らず、外した同じ行は active に戻す", async () => {
    const { backend, sato, periodId } = await setup();
    asManager(backend, sato.id);
    const row = await addMyShift(backend, periodId, { date: "2027-01-07", start: "09:00", end: "12:00" });
    await cutShift(backend, row.id);
    const other = await addMyShift(backend, periodId, { date: "2027-01-07", start: "13:00", end: "15:00" });
    expect(other.id).not.toBe(row.id);
    const again = await addMyShift(backend, periodId, { date: "2027-01-07", start: "09:00", end: "12:00" });
    expect(again.id).toBe(row.id);
    const rows = await backend.listShifts();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === "active")).toBe(true);
  });

  it("addShift は終了 00:00 を 24:00 に直し、09:15 は断る", async () => {
    const { backend, sato } = await setup();
    const row = await addShift(backend, { staffId: sato.id, date: "2027-01-06", start: "17:00", end: "00:00" });
    expect(row.end).toBe("24:00");
    expect((await backend.listShifts())[0].end).toBe("24:00");
    await expect(
      addShift(backend, { staffId: sato.id, date: "2027-01-07", start: "09:15", end: "17:00" }),
    ).rejects.toThrow(STEP);
  });

  it("前からの部品: addShift と backend.listShifts()（引数なし）が前と同じに動く", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    const sato = await addStaff(backend, key, "さとう");
    const row = await addShift(backend, { staffId: sato.id, date: "2026-12-05", start: "09:00", end: "17:00" });
    expect(row).toEqual({ id: row.id, staffId: sato.id, date: "2026-12-05", start: "09:00", end: "17:00" });
    const rows = await backend.listShifts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: row.id, staffId: sato.id, date: "2026-12-05", start: "09:00", end: "17:00" });
  });

  it("changeShiftTime も 00:00 を 24:00 に直し、09:15 を断る。restoreShift・deleteShift", async () => {
    const { backend, sato } = await setup();
    const row = await addShift(backend, { staffId: sato.id, date: "2027-01-06", start: "09:00", end: "17:00" });
    await changeShiftTime(backend, row.id, { start: "18:00", end: "00:00" });
    expect((await backend.listShifts())[0]).toMatchObject({ start: "18:00", end: "24:00", edited: true });
    await expect(changeShiftTime(backend, row.id, { start: "09:15", end: "12:00" })).rejects.toThrow(STEP);
    await expect(changeShiftTime(backend, "", { start: "09:00", end: "12:00" })).rejects.toThrow(
      "シフトをえらんでください",
    );
    await cutShift(backend, row.id);
    await restoreShift(backend, row.id);
    expect((await backend.listShifts())[0].status).toBe("active");
    await deleteShift(backend, row.id);
    expect(await backend.listShifts()).toEqual([]);
  });

  it("listAllShifts は外した行もふくみ、label と note を付ける", async () => {
    const { backend, key, sato, tanaka, periodId } = await setup();
    const a = await addShift(backend, { staffId: sato.id, date: "2027-01-05", start: "09:00", end: "17:00" });
    const b = await addShift(backend, { staffId: tanaka.id, date: "2027-01-05", start: "13:00", end: "18:00" });
    const c = await addShift(backend, { staffId: tanaka.id, date: "2027-01-06", start: "10:00", end: "12:00" });
    await addShift(backend, { staffId: tanaka.id, date: "2027-01-30", start: "10:00", end: "12:00" });
    await cutShift(backend, b.id);
    await changeShiftTime(backend, c.id, { start: "10:00", end: "14:00" });
    const all = await listAllShifts(backend, key, periodId);
    expect(all.map((s) => [s.id, s.label, s.note, s.name])).toEqual([
      [a.id, "1/5(火) 09:00〜17:00 さとう", "", "さとう"],
      [b.id, "1/5(火) 13:00〜18:00 たなか", "外した", "たなか"],
      [c.id, "1/6(水) 10:00〜14:00 たなか", "時間を変えた", "たなか"],
    ]);
    await expect(listAllShifts(backend, undefined as unknown as CryptoKey, periodId)).rejects.toThrow(NO_KEY);
    await expect(listAllShifts(backend, key, "")).rejects.toThrow(PICK_PERIOD);
  });
});

describe("store: 全体表 listDayBoard", () => {
  it("期間の全部の日、重なり・外した行・変えた行・不足・読めない名前", async () => {
    const { backend, key, sato, tanaka, periodId } = await setup();
    await addShift(backend, { staffId: sato.id, date: "2027-01-05", start: "09:00", end: "17:00" });
    await addShift(backend, { staffId: sato.id, date: "2027-01-05", start: "10:00", end: "12:00" });
    await addShift(backend, { staffId: tanaka.id, date: "2027-01-05", start: "13:00", end: "18:00" });
    const cut = await addShift(backend, { staffId: tanaka.id, date: "2027-01-06", start: "09:00", end: "12:00" });
    await cutShift(backend, cut.id);
    const changed = await addShift(backend, { staffId: sato.id, date: "2027-01-07", start: "09:00", end: "17:00" });
    await changeShiftTime(backend, changed.id, { start: "09:00", end: "13:00" });
    await backend.putStaff([{ id: "bad", nameEnc: "こわれた", keyVersion: 1 }]);
    await addShift(backend, { staffId: "bad", date: "2027-01-08", start: "09:00", end: "12:00" });

    asMember(backend, sato.id);
    const board = await listDayBoard(backend, key, periodId);
    expect(board).toHaveLength(14);
    expect(board[0].date).toBe("2027-01-05");
    expect(board[13].date).toBe("2027-01-18");

    expect(board[0]).toMatchObject({
      label: "1/5(火)",
      required: 1,
      special: false,
      count: 2,
      diff: 1,
      short: false,
      shortText: "",
      who: "さとう 09:00〜17:00、さとう 10:00〜12:00、たなか 13:00〜18:00",
    });
    expect(board[0].shifts.map((s) => [s.name, s.start, s.mine])).toEqual([
      ["さとう", "09:00", true],
      ["さとう", "10:00", true],
      ["たなか", "13:00", false],
    ]);
    expect(board[1]).toMatchObject({ count: 0, diff: -1, short: true, shortText: "-1", who: "" });
    expect(board[2]).toMatchObject({ count: 1, shortText: "", who: "さとう 09:00〜13:00" });
    expect(board[3]).toMatchObject({ count: 1, who: "（読めない名前） 09:00〜12:00" });
  });

  it("setWeekdayRequired・setDayRequired・clearDayRequired", async () => {
    const { backend, key, sato, periodId } = await setup();
    // 2027-01-11 は月曜
    await addShift(backend, { staffId: sato.id, date: "2027-01-11", start: "09:00", end: "17:00" });
    await addShift(backend, { staffId: sato.id, date: "2027-01-12", start: "09:00", end: "17:00" });
    await setWeekdayRequired(backend, "月", "2");
    let board = await listDayBoard(backend, key, periodId);
    const monday = () => board.find((d) => d.date === "2027-01-11");
    const tuesday = () => board.find((d) => d.date === "2027-01-12");
    expect(monday()).toMatchObject({ required: 2, count: 1, diff: -1, short: true, shortText: "-1" });

    await expect(setWeekdayRequired(backend, "月", "1.5")).rejects.toThrow(NUMBER);
    await expect(setWeekdayRequired(backend, "月", "abc")).rejects.toThrow(NUMBER);
    await expect(setWeekdayRequired(backend, "月", "")).rejects.toThrow(NUMBER);
    await expect(setWeekdayRequired(backend, "月", "100")).rejects.toThrow(NUMBER);
    await expect(setWeekdayRequired(backend, "", "2")).rejects.toThrow("曜日をえらんでください");

    await setDayRequired(backend, "2027-01-12", "3");
    board = await listDayBoard(backend, key, periodId);
    expect(tuesday()).toMatchObject({ required: 3, special: true, diff: -2, shortText: "-2" });
    expect(board.filter((d) => d.special === true)).toHaveLength(1);
    await expect(setDayRequired(backend, "2027-01-12", "1.5")).rejects.toThrow(NUMBER);

    await clearDayRequired(backend, "2027-01-12");
    board = await listDayBoard(backend, key, periodId);
    expect(tuesday()).toMatchObject({ required: 1, special: false, diff: 0, shortText: "" });
  });

  it("期間と鍵の呼びまちがいは日本語で断る", async () => {
    const { backend, key, periodId } = await setup();
    await expect(listDayBoard(backend, key, "none")).rejects.toThrow(PICK_PERIOD);
    await expect(listDayBoard(backend, undefined as unknown as CryptoKey, periodId)).rejects.toThrow(NO_KEY);
  });

  it("期間が1つも無いとき、select が空のまま押しても「期間をえらんでください」", async () => {
    const backend = createMemoryBackend({ now: NOW });
    const key = await setupWorkspace(backend, PASS, FAST);
    await expect(addMyShift(backend, "", { date: "2027-01-06", start: "09:00", end: "12:00" })).rejects.toThrow(
      PICK_PERIOD,
    );
    await expect(listDayBoard(backend, key, "")).rejects.toThrow(PICK_PERIOD);
  });
});

describe("store: 古い行（前のアプリのお試しのデータ）", () => {
  it("status の無い行・09:15・終了が開始より前の行があっても、一覧と全体表が例外を出さない", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    const key = await setupWorkspace(backend, PASS, FAST);
    const sato = await addStaff(backend, key, "さとう");
    await addPeriod(backend, { start: "2027-01-05", end: "2027-01-18", deadline: "2027-01-05" });
    const periodId = (await listPeriods(backend))[0].id;
    storage.setItem(
      `${PREFIX}shifts`,
      JSON.stringify([
        { id: "a", staffId: sato.id, date: "2027-01-05", start: "09:00", end: "17:00" },
        { id: "b", staffId: sato.id, date: "2027-01-05", start: "10:00", end: "12:00" },
        { id: "c", staffId: sato.id, date: "2027-01-06", start: "09:15", end: "17:00" },
        { id: "d", staffId: sato.id, date: "2027-01-07", start: "22:00", end: "05:00" },
        { id: "e", staffId: "gone", date: "2027-01-08", start: "09:00", end: "12:00" },
      ]),
    );
    await claimStaff(backend, sato.id);
    const board = await listDayBoard(backend, key, periodId);
    expect(board[0].count).toBe(1);
    expect(board[1].who).toBe("さとう 09:15〜17:00");
    expect(board[3].who).toBe("（読めない名前） 09:00〜12:00");
    const mine = await listMyShifts(backend, periodId);
    expect(mine.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    const all = await listAllShifts(backend, key, periodId);
    expect(all).toHaveLength(5);
  });
});

describe("store: 名前", () => {
  it("addStaff は前後の空白を取って同じ名前を断る", async () => {
    const backend = createMemoryBackend({ now: NOW });
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, " さとう ");
    await expect(addStaff(backend, key, " さとう ")).rejects.toThrow(
      "同じ名前の人が、もういます。見分けられる名前にしてください",
    );
    expect(await backend.listStaff()).toHaveLength(1);
  });

  it("listStaffNames は claimed・mine を付け、claimStaff・releaseStaff・getMe・setTrialRole が backend を呼ぶ", async () => {
    const { backend, key, sato, tanaka } = await setup();
    expect(await getMe(backend)).toEqual({ role: "manager", staffId: null, trial: true });
    await setTrialRole(backend, "member");
    expect((await getMe(backend)).role).toBe("member");
    await expect(claimStaff(backend, "")).rejects.toThrow("名前をえらんでください");
    await claimStaff(backend, sato.id);
    expect(await listStaffNames(backend, key)).toEqual([
      { id: sato.id, name: "さとう", claimed: true, mine: true },
      { id: tanaka.id, name: "たなか", claimed: false, mine: false },
    ]);
    asManager(backend, sato.id);
    await releaseStaff(backend, sato.id);
    expect((await getMe(backend)).staffId).toBeNull();
  });
});
