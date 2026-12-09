import { describe, expect, it } from "vitest";
import { createLocalBackend } from "../../../templates/shift-privacy/local-backend.js";
import { createMemoryBackend } from "../../../templates/shift-privacy/memory-backend.js";
import { REASONS } from "../../../templates/shift-privacy/rules.js";

// 日本の今日は 2027-01-04（月）。
const NOW = () => new Date("2027-01-04T03:00:00Z");
const PREFIX = "shift-privacy:";
const STEP = "時間は30分きざみで入れてください（例: 09:00、09:30）";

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

/** 店長で期間（しめきり前と後）とスタッフ s1・s2 を作り、スタッフ s1 になった backend */
async function memberSetup() {
  const { map, storage } = fakeStorage();
  const backend = createLocalBackend(storage, PREFIX, { now: NOW });
  await backend.putStaff([
    { id: "s1", nameEnc: "v1.a", keyVersion: 1 },
    { id: "s2", nameEnc: "v1.b", keyVersion: 1 },
  ]);
  // しめきり前（1/1〜1/14、しめきり 1/5）
  await backend.putPeriod({ id: "open", start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-05" });
  // しめきり後（1/15〜1/28、しめきり 1/03）
  await backend.putPeriod({ id: "closed", start: "2027-01-15", end: "2027-01-28", deadline: "2027-01-03" });
  await backend.setTrialRole("member");
  await backend.claimStaff("s1");
  return { map, storage, backend };
}

const row = (over: Partial<{ id: string; staffId: string; date: string; start: string; end: string }> = {}) => ({
  id: crypto.randomUUID(),
  staffId: "s1",
  date: "2027-01-05",
  start: "09:00",
  end: "17:00",
  ...over,
});

describe("local-backend: 前のデータ", () => {
  it("status の無い古い行・重なった行・09:15・終了が前の行を、そのまま読んで既定の値を付ける", async () => {
    const { storage } = fakeStorage();
    const old = [
      { id: "a", staffId: "s1", date: "2027-01-05", start: "09:00", end: "17:00" },
      { id: "b", staffId: "s1", date: "2027-01-05", start: "10:00", end: "12:00" },
      { id: "c", staffId: "s1", date: "2027-01-06", start: "09:15", end: "17:00" },
      { id: "d", staffId: "s2", date: "2027-01-04", start: "22:00", end: "05:00" },
    ];
    storage.setItem(`${PREFIX}shifts`, JSON.stringify(old));
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    const rows = await backend.listShifts();
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.status).toBe("active");
      expect(r.edited).toBe(false);
    }
    expect(rows.map((r) => r.id)).toEqual(["d", "a", "b", "c"]);
    expect(rows.find((r) => r.id === "c")?.start).toBe("09:15");
    expect(await backend.getMe()).toEqual({ role: "manager", staffId: null, trial: true });
    expect(await backend.listPeriods()).toEqual([]);
    expect(await backend.getRequired("2027-01-01", "2027-01-31")).toEqual({
      weekdays: [1, 1, 1, 1, 1, 1, 1],
      dates: [],
    });
  });

  it("replaceAll のあと、役・期間が残る", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    await backend.putPeriod({ start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-05" });
    await backend.setTrialRole("member");
    await backend.replaceAll({ salt: "s", iterations: 1, verifier: "v", keyVersion: 2 }, []);
    expect((await backend.getMe()).role).toBe("member");
    expect(await backend.listPeriods()).toHaveLength(1);
  });

  it("now() は options.now の時計を返す", () => {
    const { storage } = fakeStorage();
    expect(createLocalBackend(storage, PREFIX, { now: NOW }).now().toISOString()).toBe(
      "2027-01-04T03:00:00.000Z",
    );
    expect(createLocalBackend(storage).now()).toBeInstanceOf(Date);
  });
});

describe("local-backend: 役", () => {
  it("setTrialRole はどちらに切りかえても名前を外し、ほかの役は Error", async () => {
    const { backend } = await memberSetup();
    expect((await backend.getMe()).staffId).toBe("s1");
    expect(await backend.listClaims()).toEqual([{ staffId: "s1", mine: true }]);
    await backend.setTrialRole("member");
    expect(await backend.getMe()).toEqual({ role: "member", staffId: null, trial: true });
    expect(await backend.listClaims()).toEqual([]);
    await backend.claimStaff("s1");
    await backend.setTrialRole("manager");
    expect(await backend.getMe()).toEqual({ role: "manager", staffId: null, trial: true });
    await expect(backend.setTrialRole("boss")).rejects.toThrow(Error);
  });

  it("claimStaff: 無い id と、2つ目の名前は断る", async () => {
    const { backend } = await memberSetup();
    await expect(backend.claimStaff("s2")).rejects.toThrow("もう自分の名前をえらんでいます");
    await backend.setTrialRole("member");
    await expect(backend.claimStaff("nobody")).rejects.toThrow(
      "その名前は、えらべません。店長に聞いてください",
    );
  });

  it("releaseStaff は店長だけ。外すと名前が null に戻る", async () => {
    const { backend } = await memberSetup();
    await expect(backend.releaseStaff("s1")).rejects.toThrow(REASONS.managerOnly);
    await backend.setTrialRole("manager");
    await backend.claimStaff("s2");
    await backend.releaseStaff("s2");
    expect((await backend.getMe()).staffId).toBeNull();
    await expect(backend.releaseStaff("s2")).rejects.toThrow("その名前は、まだえらばれていません");
  });
});

describe("local-backend: シフトを足す・取り消す（スタッフ）", () => {
  it("しめきり前の期間のあしたに足せる", async () => {
    const { backend } = await memberSetup();
    await backend.putShift(row({ id: "x" }));
    const rows = await backend.listShifts();
    expect(rows).toEqual([
      { id: "x", staffId: "s1", date: "2027-01-05", start: "09:00", end: "17:00", status: "active", edited: false },
    ]);
  });

  it("他人・きのう・しめきり後・期間の外・09:15 は断る", async () => {
    const { backend } = await memberSetup();
    await expect(backend.putShift(row({ staffId: "s2" }))).rejects.toThrow(REASONS.notMine);
    await expect(backend.putShift(row({ date: "2027-01-03" }))).rejects.toThrow(REASONS.past);
    await expect(backend.putShift(row({ date: "2027-01-20" }))).rejects.toThrow(REASONS.pastDeadline);
    await expect(backend.putShift(row({ date: "2027-02-10" }))).rejects.toThrow(REASONS.noPeriod);
    await expect(backend.putShift(row({ start: "09:15" }))).rejects.toThrow(STEP);
    await expect(backend.putShift(row({ end: "17:10" }))).rejects.toThrow(STEP);
    expect(await backend.listShifts()).toEqual([]);
  });

  it("名前をえらんでいなければ断る", async () => {
    const { backend } = await memberSetup();
    await backend.setTrialRole("member");
    await expect(backend.putShift(row())).rejects.toThrow(REASONS.noName);
  });

  it("同じシフトと、1日5つ目は断る", async () => {
    const { backend } = await memberSetup();
    await backend.putShift(row({ start: "09:00", end: "10:00" }));
    await expect(backend.putShift(row({ start: "09:00", end: "10:00" }))).rejects.toThrow(REASONS.duplicate);
    await backend.putShift(row({ start: "10:00", end: "11:00" }));
    await backend.putShift(row({ start: "11:00", end: "12:00" }));
    await backend.putShift(row({ start: "12:00", end: "13:00" }));
    await expect(backend.putShift(row({ start: "13:00", end: "14:00" }))).rejects.toThrow(REASONS.dayFull);
  });

  it("deleteShift: 自分の行は消せる。店長が時間を変えた行・外した行は断る", async () => {
    const { backend } = await memberSetup();
    await backend.putShift(row({ id: "a", date: "2027-01-05" }));
    await backend.putShift(row({ id: "b", date: "2027-01-06" }));
    await backend.putShift(row({ id: "c", date: "2027-01-07" }));
    await backend.deleteShift("a");
    expect((await backend.listShifts()).map((r) => r.id)).toEqual(["b", "c"]);
    await backend.setTrialRole("manager");
    await backend.setShiftTime("b", "10:00", "17:00");
    await backend.setShiftStatus("c", "cut");
    await backend.setTrialRole("member");
    await backend.claimStaff("s1");
    await expect(backend.deleteShift("b")).rejects.toThrow(REASONS.editedCancel);
    await expect(backend.deleteShift("c")).rejects.toThrow(REASONS.dayLocked);
    // 店長が手を入れた日には、もう足せない
    await expect(backend.putShift(row({ date: "2027-01-06", start: "18:00", end: "19:00" }))).rejects.toThrow(
      REASONS.dayLocked,
    );
  });

  it("deleteShift: 他人の行は断る", async () => {
    const { backend } = await memberSetup();
    await backend.setTrialRole("manager");
    await backend.putShift(row({ id: "other", staffId: "s2" }));
    await backend.setTrialRole("member");
    await backend.claimStaff("s1");
    await expect(backend.deleteShift("other")).rejects.toThrow(REASONS.notMine);
  });
});

describe("local-backend: 店長だけの操作", () => {
  it("setShiftTime のあと edited が true。スタッフは断る", async () => {
    const { backend } = await memberSetup();
    await backend.putShift(row({ id: "x" }));
    await expect(backend.setShiftTime("x", "10:00", "17:00")).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.setShiftStatus("x", "cut")).rejects.toThrow(REASONS.managerOnly);
    await backend.setTrialRole("manager");
    await expect(backend.setShiftTime("x", "10:15", "17:00")).rejects.toThrow(STEP);
    await backend.setShiftTime("x", "10:00", "24:00");
    const [x] = await backend.listShifts();
    expect(x).toMatchObject({ start: "10:00", end: "24:00", edited: true, status: "active" });
    await backend.setShiftStatus("x", "cut");
    expect((await backend.listShifts())[0]).toMatchObject({ status: "cut", edited: true });
  });

  it("店長は期間・しめきりにしばられない", async () => {
    const { backend } = await memberSetup();
    await backend.setTrialRole("manager");
    await backend.putShift(row({ staffId: "s2", date: "2026-12-01" }));
    await backend.putShift(row({ staffId: "s2", date: "2027-01-20" }));
    expect(await backend.listShifts()).toHaveLength(2);
  });

  it("期間・人数を変えるのは店長だけ", async () => {
    const { backend } = await memberSetup();
    const p = { start: "2027-02-01", end: "2027-02-10", deadline: "2027-01-25" };
    await expect(backend.putPeriod(p)).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.setPeriodDeadline("open", "2027-01-10")).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.deletePeriod("open")).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.putWeekdayRequired(1, 2)).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.putDateRequired("2027-01-05", 2)).rejects.toThrow(REASONS.managerOnly);
    await expect(backend.deleteDateRequired("2027-01-05")).rejects.toThrow(REASONS.managerOnly);
  });

  it("putPeriod: 32日・重なり・空は periodProblem の文で断る", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    await expect(
      backend.putPeriod({ start: "2027-01-01", end: "2027-02-01", deadline: "2026-12-25" }),
    ).rejects.toThrow("期間は31日までにしてください");
    await backend.putPeriod({ start: "2027-01-01", end: "2027-01-31", deadline: "2026-12-25" });
    await expect(
      backend.putPeriod({ start: "2027-01-31", end: "2027-02-05", deadline: "2027-01-20" }),
    ).rejects.toThrow("ほかの期間と重なっています");
    await expect(backend.putPeriod({ start: "", end: "2027-02-05", deadline: "2027-01-20" })).rejects.toThrow(
      "はじめ・おわり・しめきりを入れてください",
    );
    await backend.putPeriod({ start: "2027-02-01", end: "2027-02-14", deadline: "2027-01-25" });
    const periods = await backend.listPeriods();
    expect(periods.map((p) => p.start)).toEqual(["2027-01-01", "2027-02-01"]);
    expect(typeof periods[0].id).toBe("string");
  });

  it("setPeriodDeadline・deletePeriod は、無い期間で投げる", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    await backend.putPeriod({ id: "p", start: "2027-01-01", end: "2027-01-14", deadline: "2026-12-25" });
    await backend.setPeriodDeadline("p", "2027-01-10");
    expect((await backend.listPeriods())[0].deadline).toBe("2027-01-10");
    await expect(backend.setPeriodDeadline("p", "")).rejects.toThrow("はじめ・おわり・しめきりを入れてください");
    await expect(backend.setPeriodDeadline("none", "2027-01-10")).rejects.toThrow(Error);
    await expect(backend.deletePeriod("none")).rejects.toThrow(Error);
    await backend.deletePeriod("p");
    expect(await backend.listPeriods()).toEqual([]);
  });

  it("必要な人数: 曜日・その日・戻す。dates は範囲の中だけ", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    await backend.putWeekdayRequired(0, 3);
    await backend.putWeekdayRequired(0, 2);
    await backend.putDateRequired("2027-01-10", 4);
    await backend.putDateRequired("2027-01-05", 0);
    await backend.putDateRequired("2027-03-01", 5);
    expect(await backend.getRequired("2027-01-01", "2027-01-31")).toEqual({
      weekdays: [2, 1, 1, 1, 1, 1, 1],
      dates: [
        { date: "2027-01-05", required: 0 },
        { date: "2027-01-10", required: 4 },
      ],
    });
    await backend.deleteDateRequired("2027-01-10");
    await backend.deleteDateRequired("2027-01-10"); // 0行でも投げない
    expect((await backend.getRequired("2027-01-01", "2027-01-31")).dates).toEqual([
      { date: "2027-01-05", required: 0 },
    ]);
    await expect(backend.putWeekdayRequired(7, 1)).rejects.toThrow(Error);
    await expect(backend.putDateRequired("2027-01-05", 100)).rejects.toThrow(Error);
    await expect(backend.putDateRequired("2027-01-05", 1.5)).rejects.toThrow(Error);
  });
});

describe("local-backend: listShifts", () => {
  it("範囲の行だけを日付・開始の順で。引数なしは全部", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage, PREFIX, { now: NOW });
    await backend.putShift(row({ id: "late", date: "2027-01-06", start: "13:00", end: "18:00" }));
    await backend.putShift(row({ id: "early", date: "2027-01-06", start: "09:00", end: "12:00" }));
    await backend.putShift(row({ id: "first", date: "2027-01-05" }));
    await backend.putShift(row({ id: "before", date: "2027-01-04" }));
    await backend.putShift(row({ id: "after", date: "2027-01-07" }));
    expect((await backend.listShifts("2027-01-05", "2027-01-06")).map((r) => r.id)).toEqual([
      "first",
      "early",
      "late",
    ]);
    expect(await backend.listShifts()).toHaveLength(5);
  });
});

describe("memory-backend", () => {
  it("role と staffId を最初に入れられ、引数なしは店長", async () => {
    expect(await createMemoryBackend({ role: "member", staffId: "s1" }).getMe()).toEqual({
      role: "member",
      staffId: "s1",
      trial: true,
    });
    expect(await createMemoryBackend().getMe()).toEqual({ role: "manager", staffId: null, trial: true });
  });

  it("__setMe で役と名前を変えられ、決まりは local と同じ", async () => {
    const backend = createMemoryBackend({ now: NOW });
    await backend.putPeriod({ id: "open", start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-05" });
    await backend.__setMe("member", "s1");
    expect(await backend.getMe()).toEqual({ role: "member", staffId: "s1", trial: true });
    await backend.putShift(row({ id: "x" }));
    await expect(backend.putShift(row({ date: "2027-01-03" }))).rejects.toThrow(REASONS.past);
    expect(backend.now().toISOString()).toBe("2027-01-04T03:00:00.000Z");
  });

  it("2つの memory-backend は、データを分けて持つ", async () => {
    const a = createMemoryBackend();
    const b = createMemoryBackend();
    await a.putShift(row());
    expect(await a.listShifts()).toHaveLength(1);
    expect(await b.listShifts()).toEqual([]);
  });
});
