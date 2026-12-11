import { describe, expect, it } from "vitest";
import {
  REASONS,
  canAddShift,
  canChangeShift,
  daysBetween,
  isEntryOpen,
  isTimeOk,
  managerOnly,
  periodOf,
  periodProblem,
  requiredFor,
  summarizeDays,
  todayJst,
  weekdayOf,
} from "../../../templates/shift-privacy/rules.js";

const today = "2027-01-04";
const P = { id: "p1", start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-05" };
const me = { role: "member" as const, staffId: "s1" };
const boss = { role: "manager" as const, staffId: null };

describe("REASONS", () => {
  it("設計書 §5 の文と1字も同じ", () => {
    expect(REASONS).toEqual({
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
  });
});

describe("日付", () => {
  it("todayJst は日本時間の0時で日が変わる", () => {
    expect(todayJst(new Date("2027-01-04T14:59:59Z"))).toBe("2027-01-04");
    expect(todayJst(new Date("2027-01-04T15:00:00Z"))).toBe("2027-01-05");
  });

  it("todayJst は引数なしでも日付の形を返す", () => {
    expect(todayJst()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("weekdayOf", () => {
    expect(weekdayOf("2027-01-01")).toBe("金");
    expect(weekdayOf("2027-01-04")).toBe("月");
    expect(weekdayOf("2027-01-03")).toBe("日");
  });

  it("daysBetween は両端をふくみ、年と月をまたぐ", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(daysBetween("2027-02-27", "2027-03-01")).toEqual(["2027-02-27", "2027-02-28", "2027-03-01"]);
    expect(daysBetween("2027-01-05", "2027-01-05")).toEqual(["2027-01-05"]);
    expect(daysBetween("2027-01-05", "2027-01-04")).toEqual([]);
  });
});

describe("isTimeOk", () => {
  it.each(["09:00", "09:30", "00:00", "23:30"])("%s は通す", (t) => {
    expect(isTimeOk(t, false)).toBe(true);
    expect(isTimeOk(t, true)).toBe(true);
  });

  it.each(["09:15", "23:59", "9:00", "", "24:30", "25:00", "09:00 "])("%j は断る", (t) => {
    expect(isTimeOk(t, false)).toBe(false);
    expect(isTimeOk(t, true)).toBe(false);
  });

  it("24:00 は終了のときだけ通す", () => {
    expect(isTimeOk("24:00", true)).toBe(true);
    expect(isTimeOk("24:00", false)).toBe(false);
  });

  it("文字でないものは断る", () => {
    expect(isTimeOk(undefined as unknown as string, false)).toBe(false);
    expect(isTimeOk(null as unknown as string, true)).toBe(false);
  });
});

describe("期間", () => {
  it("periodOf はその日をふくむ期間を返す", () => {
    expect(periodOf([P], "2027-01-01")).toBe(P);
    expect(periodOf([P], "2027-01-14")).toBe(P);
    expect(periodOf([P], "2027-01-15")).toBeNull();
    expect(periodOf([], "2027-01-04")).toBeNull();
  });

  it("isEntryOpen", () => {
    expect(isEntryOpen([P], "2027-01-04", today)).toBe(true);
    expect(isEntryOpen([P], "2027-01-03", today)).toBe(false);
    expect(isEntryOpen([P], "2027-01-15", today)).toBe(false);
    expect(isEntryOpen([P], "2027-01-10", "2027-01-06")).toBe(false);
    expect(isEntryOpen([P], "2027-01-10", "2027-01-05")).toBe(true);
    expect(isEntryOpen([], "2027-01-10", today)).toBe(false);
  });
});

type Row = {
  staffId: string;
  date: string;
  start?: string;
  end?: string;
  status: "active" | "cut";
  edited: boolean;
};
const row = (over: Partial<Row> = {}): Row => ({
  staffId: "s1",
  date: "2027-01-10",
  start: "09:00",
  end: "17:00",
  status: "active",
  edited: false,
  ...over,
});

describe("canChangeShift（取り消し）: 理由の順は §5 の表のとおり", () => {
  const P2 = { id: "p2", start: "2027-01-20", end: "2027-01-25", deadline: "2027-01-19" };
  it.each([
    ["店長は期間外でもよい", boss, row({ date: "2027-01-20" }), [P], today, ""],
    ["店長は過去でもよい", boss, row({ date: "2027-01-02" }), [P], today, ""],
    ["店長はしめきり後でもよい", boss, row(), [P], "2027-01-06", ""],
    ["店長は時間を変えた行・外した行でもよい", boss, row({ edited: true, status: "cut" }), [P], today, ""],
    [
      "名前なし + 他人の行 + 過去",
      { role: "member", staffId: null },
      row({ staffId: "s2", date: "2027-01-02" }),
      [P],
      today,
      REASONS.noName,
    ],
    ["他人の行 + 過去", me, row({ staffId: "s2", date: "2027-01-02" }), [P], today, REASONS.notMine],
    ["過去 + 期間外", me, row({ date: "2026-12-20" }), [P], today, REASONS.past],
    ["期間外", me, row({ date: "2027-01-15" }), [P, P2], today, REASONS.noPeriod],
    ["しめきり後", me, row({ edited: true }), [P], "2027-01-06", REASONS.pastDeadline],
    ["時間を変えた行の取り消し", me, row({ edited: true }), [P], today, REASONS.editedCancel],
    ["外した行の取り消し", me, row({ status: "cut" }), [P], today, REASONS.dayLocked],
    ["自分の行・期間内・しめきり前", me, row(), [P], today, ""],
    ["今日の行はよい", me, row({ date: today }), [P], today, ""],
    ["しめきり当日はよい", me, row(), [P], "2027-01-05", ""],
  ] as const)("%s", (_label, who, r, periods, t, reason) => {
    const v = canChangeShift(who, r, [...periods], t);
    expect(v).toEqual({ ok: reason === "", reason });
  });
});

describe("canAddShift（足す）", () => {
  const add = { staffId: "s1", date: "2027-01-10", start: "09:00", end: "17:00" };

  it("ふつうに足せる", () => {
    expect(canAddShift(me, add, [P], today, [])).toEqual({ ok: true, reason: "" });
  });

  it("名前なし・他人・過去・期間外・しめきり後は canChangeShift と同じ順", () => {
    expect(canAddShift({ role: "member", staffId: null }, add, [P], today, []).reason).toBe(REASONS.noName);
    expect(canAddShift(me, { ...add, staffId: "s2" }, [P], today, []).reason).toBe(REASONS.notMine);
    expect(canAddShift(me, { ...add, date: "2027-01-02" }, [P], today, []).reason).toBe(REASONS.past);
    expect(canAddShift(me, { ...add, date: "2027-01-15" }, [P], today, []).reason).toBe(REASONS.noPeriod);
    expect(canAddShift(me, add, [P], "2027-01-06", []).reason).toBe(REASONS.pastDeadline);
  });

  it.each([
    ["外した行がある日", [row({ start: "18:00", end: "20:00", status: "cut" })]],
    ["時間を変えた行がある日", [row({ start: "18:00", end: "20:00", edited: true })]],
  ])("%s は、期間内・しめきり前でも dayLocked", (_label, dayRows) => {
    expect(canAddShift(me, add, [P], today, dayRows)).toEqual({ ok: false, reason: REASONS.dayLocked });
  });

  it("店長が手を入れた日の理由は、同じシフト・4つより先", () => {
    const dayRows = [row({ status: "cut" }), row({ start: "10:00" }), row({ start: "11:00" }), row({ start: "12:00" })];
    expect(canAddShift(me, add, [P], today, dayRows).reason).toBe(REASONS.dayLocked);
  });

  it("同じ (start, end) の行があれば duplicate", () => {
    expect(canAddShift(me, add, [P], today, [row()])).toEqual({ ok: false, reason: REASONS.duplicate });
    expect(canAddShift(boss, add, [P], today, [row()])).toEqual({ ok: false, reason: REASONS.duplicate });
  });

  it("時間が重なるだけなら足せる", () => {
    expect(canAddShift(me, add, [P], today, [row({ start: "10:00", end: "12:00" })]).ok).toBe(true);
  });

  it("4行あれば dayFull（店長にも当てる）", () => {
    const four = ["06:00", "07:00", "08:00", "10:00"].map((s) => row({ start: s, end: "23:00" }));
    expect(canAddShift(me, add, [P], today, four)).toEqual({ ok: false, reason: REASONS.dayFull });
    expect(canAddShift(boss, add, [P], today, four)).toEqual({ ok: false, reason: REASONS.dayFull });
  });

  it("4行には cut の行もふくむ（店長）", () => {
    const four = ["06:00", "07:00", "08:00"].map((s) => row({ start: s, end: "23:00" }));
    four.push(row({ start: "10:00", end: "23:00", status: "cut" }));
    expect(canAddShift(boss, add, [P], today, four).reason).toBe(REASONS.dayFull);
  });

  it("店長は dayLocked を受けず、期間外・過去・しめきり後でも足せる", () => {
    const locked = [row({ start: "18:00", end: "20:00", status: "cut" }), row({ start: "06:00", end: "08:00", edited: true })];
    expect(canAddShift(boss, add, [P], today, locked)).toEqual({ ok: true, reason: "" });
    expect(canAddShift(boss, { ...add, date: "2026-12-01" }, [], "2027-01-30", [])).toEqual({ ok: true, reason: "" });
  });

  it("店長が、外した同じシフトを足すのは「戻す」なので duplicate・dayFull にならない", () => {
    const dayRows = [
      row({ status: "cut" }),
      row({ start: "06:00", end: "23:00" }),
      row({ start: "07:00", end: "23:00" }),
      row({ start: "08:00", end: "23:00" }),
    ];
    expect(canAddShift(boss, add, [P], today, dayRows)).toEqual({ ok: true, reason: "" });
  });

  it("dayRows にちがう人・ちがう日の行がまざっていても数えない", () => {
    const others = [
      row({ staffId: "s2" }),
      row({ date: "2027-01-11" }),
      row({ staffId: "s2", status: "cut", start: "06:00" }),
    ];
    expect(canAddShift(me, add, [P], today, others).ok).toBe(true);
  });
});

describe("managerOnly", () => {
  it("スタッフは断り、店長は通す", () => {
    expect(managerOnly({ role: "member", staffId: "s1" })).toEqual({ ok: false, reason: "これは店長だけができます" });
    expect(managerOnly(boss)).toEqual({ ok: true, reason: "" });
  });
});

describe("requiredFor", () => {
  const req = { weekdays: [1, 2, 1, 1, 1, 1, 1], dates: [{ date: "2027-01-04", required: 3 }] };
  it("日の上書きが曜日の数に勝つ", () => {
    expect(requiredFor(req, "2027-01-04")).toBe(3);
    expect(requiredFor(req, "2027-01-11")).toBe(2);
    expect(requiredFor(req, "2027-01-05")).toBe(1);
  });

  it("行が無い曜日は1", () => {
    expect(requiredFor({ weekdays: [], dates: [] }, "2027-01-04")).toBe(1);
  });

  it("0 も数として使う", () => {
    expect(requiredFor({ weekdays: [0, 0, 0, 0, 0, 0, 0], dates: [] }, "2027-01-04")).toBe(0);
    expect(requiredFor({ weekdays: [], dates: [{ date: "2027-01-04", required: 0 }] }, "2027-01-04")).toBe(0);
  });
});

describe("summarizeDays", () => {
  const req = { weekdays: [1, 1, 1, 1, 1, 1, 1], dates: [{ date: "2027-01-02", required: 2 }] };
  const shifts = [
    row({ date: "2027-01-01", start: "09:00", end: "17:00" }),
    row({ date: "2027-01-01", start: "10:00", end: "12:00" }),
    row({ staffId: "s2", date: "2027-01-02" }),
    row({ staffId: "s3", date: "2027-01-02", status: "cut" }),
    row({ staffId: "s3", date: "2027-01-20" }),
  ];
  const days = summarizeDays(P, shifts, req);

  it("期間の日を全部、順に出す", () => {
    expect(days).toHaveLength(14);
    expect(days[0].date).toBe("2027-01-01");
    expect(days[13].date).toBe("2027-01-14");
  });

  it("同じ人の重なる2行は1人", () => {
    expect(days[0]).toEqual({ date: "2027-01-01", required: 1, count: 1, diff: 0 });
  });

  it("cut は数えない・日の上書きを使う", () => {
    expect(days[1]).toEqual({ date: "2027-01-02", required: 2, count: 1, diff: -1 });
  });

  it("だれもいない日は count 0、diff -1", () => {
    expect(days[2]).toEqual({ date: "2027-01-03", required: 1, count: 0, diff: -1 });
  });

  it("status の無い古い行は active として数える", () => {
    const old = [{ staffId: "s9", date: "2027-01-03" }] as unknown as Row[];
    expect(summarizeDays(P, old, req)[2].count).toBe(1);
  });
});

describe("periodProblem", () => {
  const others = [P];
  it("どれかが空なら「入れてください」", () => {
    expect(periodProblem(others, { start: "", end: "2027-02-01", deadline: "2027-01-20" })).toBe(
      "はじめ・おわり・しめきりを入れてください",
    );
    expect(periodProblem(others, { start: "2027-02-01", end: "2027-02-02", deadline: "" })).toBe(
      "はじめ・おわり・しめきりを入れてください",
    );
  });

  it("おわりがはじめより前", () => {
    expect(periodProblem(others, { start: "2027-02-05", end: "2027-02-04", deadline: "2027-01-20" })).toBe(
      "おわりは、はじめと同じ日か後にしてください",
    );
  });

  it("31日まで（32日は断る）", () => {
    expect(periodProblem([], { start: "2027-02-01", end: "2027-03-03", deadline: "2027-01-20" })).toBe("");
    expect(periodProblem([], { start: "2027-02-01", end: "2027-03-04", deadline: "2027-01-20" })).toBe(
      "期間は31日までにしてください",
    );
  });

  it("端が1日でも重なれば断る", () => {
    expect(periodProblem(others, { start: "2027-01-14", end: "2027-01-20", deadline: "2027-01-10" })).toBe(
      "ほかの期間と重なっています",
    );
    expect(periodProblem(others, { start: "2026-12-20", end: "2027-01-01", deadline: "2026-12-10" })).toBe(
      "ほかの期間と重なっています",
    );
    expect(periodProblem(others, { start: "2027-01-15", end: "2027-01-20", deadline: "2027-01-10" })).toBe("");
  });

  it("ignoreId の期間とは重なってよい", () => {
    expect(periodProblem(others, { start: "2027-01-01", end: "2027-01-14", deadline: "2027-01-08" }, "p1")).toBe("");
  });

  it("しめきりはどの日でもよい", () => {
    expect(periodProblem([], { start: "2027-02-01", end: "2027-02-14", deadline: "2027-03-01" })).toBe("");
  });
});
