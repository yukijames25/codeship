import { describe, expect, test } from "vitest";
import {
  nextPhase,
  canWriteRetro,
  nextStepAfter,
  nextStepLink,
  reviewFirstLink,
  phaseStatusLabel,
  changedBefore,
  phaseStatuses,
  remainingDaysLabel,
  type ArtifactRow,
  type ReviewRow,
} from "@/lib/development";

function art(id: string, phase: ArtifactRow["phase"], created_at: string, body = "本文"): ArtifactRow {
  return { id, phase, body, created_at };
}

function rev(
  id: string,
  artifact_id: string,
  phase: ReviewRow["phase"],
  status: ReviewRow["status"],
  created_at = "2026-12-09T01:00:00.000Z",
): ReviewRow {
  return {
    id,
    artifact_id,
    phase,
    status,
    result: status === "ok" ? { criteria: [], summary: "よいです" } : null,
    model: "m",
    created_at,
  };
}

describe("phaseStatuses", () => {
  test("何も無ければ plan だけ開いている", () => {
    const s = phaseStatuses([], []);
    expect(s.map((x) => x.phase)).toEqual(["plan", "requirements", "design", "tasks", "retro"]);
    expect(s.map((x) => x.unlocked)).toEqual([true, false, false, false, false]);
    expect(s.every((x) => !x.reviewed && x.versions === 0 && x.latest === null && x.latestReview === null)).toBe(
      true,
    );
  });

  test("plan に unavailable のレビューがあれば requirements が開く", () => {
    const s = phaseStatuses([art("a1", "plan", "2026-12-09T00:00:00.000Z")], [rev("r1", "a1", "plan", "unavailable")]);
    expect(s[0].reviewed).toBe(true);
    expect(s[1].unlocked).toBe(true);
    expect(s[2].unlocked).toBe(false);
  });

  test("plan に保存版だけ（レビュー無し）なら requirements は閉じている", () => {
    const s = phaseStatuses([art("a1", "plan", "2026-12-09T00:00:00.000Z")], []);
    expect(s[0].reviewed).toBe(false);
    expect(s[0].versions).toBe(1);
    expect(s[1].unlocked).toBe(false);
  });

  test("versions と latest は created_at の新しい順で決まる", () => {
    const s = phaseStatuses(
      [
        art("a1", "plan", "2026-12-08T00:00:00.000Z", "古い"),
        art("a3", "plan", "2026-12-09T05:00:00.000Z", "新しい"),
        art("a2", "plan", "2026-12-09T00:00:00.000Z", "中"),
        art("b1", "requirements", "2026-12-09T06:00:00.000Z"),
      ],
      [
        rev("r1", "a1", "plan", "ok", "2026-12-08T01:00:00.000Z"),
        rev("r2", "a2", "plan", "unavailable", "2026-12-09T01:00:00.000Z"),
      ],
    );
    expect(s[0].versions).toBe(3);
    expect(s[0].latest?.id).toBe("a3");
    expect(s[0].latest?.body).toBe("新しい");
    expect(s[0].latestReview?.id).toBe("r2");
    expect(s[1].versions).toBe(1);
    expect(s[1].latest?.id).toBe("b1");
  });
});

describe("nextPhase", () => {
  test("nextPhase は最初の未レビュー、全部済めば null", () => {
    expect(nextPhase(phaseStatuses([], []))).toBe("plan");
    const some = phaseStatuses(
      [art("a1", "plan", "2026-12-09T00:00:00.000Z")],
      [rev("r1", "a1", "plan", "ok")],
    );
    expect(nextPhase(some)).toBe("requirements");
    const all = phaseStatuses(
      [
        art("a1", "plan", "2026-12-09T00:00:00.000Z"),
        art("a2", "requirements", "2026-12-09T00:00:00.000Z"),
        art("a3", "design", "2026-12-09T00:00:00.000Z"),
        art("a4", "tasks", "2026-12-09T00:00:00.000Z"),
      ],
      [
        rev("r1", "a1", "plan", "ok"),
        rev("r2", "a2", "requirements", "unavailable"),
        rev("r3", "a3", "design", "ok"),
        rev("r4", "a4", "tasks", "ok"),
      ],
    );
    expect(nextPhase(all)).toBeNull();
  });

  test("振り返りは返さない（4つ済み・振り返りが未着手でも null）", () => {
    const all = phaseStatuses(
      ["plan", "requirements", "design", "tasks"].map((p, i) =>
        art(`a${i}`, p as ArtifactRow["phase"], "2026-12-09T00:00:00.000Z"),
      ),
      ["plan", "requirements", "design", "tasks"].map((p, i) => rev(`r${i}`, `a${i}`, p as ReviewRow["phase"], "ok")),
      { projectSaved: true },
    );
    expect(all[4].phase).toBe("retro");
    expect(all[4].reviewed).toBe(false);
    expect(nextPhase(all)).toBeNull();
    expect(nextPhase(phaseStatuses([], [], { projectSaved: true }))).toBe("plan");
  });
});

describe("phaseStatuses の振り返り", () => {
  test("プロジェクトの版があるときだけ開く（前のフェーズのレビューとは関係ない）", () => {
    expect(phaseStatuses([], [])[4].unlocked).toBe(false);
    expect(phaseStatuses([], [], { projectSaved: true })[4].unlocked).toBe(true);
    const tasksReviewed = phaseStatuses(
      [art("a4", "tasks", "2026-12-09T00:00:00.000Z")],
      [rev("r4", "a4", "tasks", "ok")],
    );
    expect(tasksReviewed[4].unlocked).toBe(false);
  });

  test("振り返りの版とレビューを数える", () => {
    const s = phaseStatuses(
      [art("e1", "retro", "2026-12-09T00:00:00.000Z"), art("e2", "retro", "2026-12-10T00:00:00.000Z", "新しい")],
      [rev("r1", "e1", "retro", "ok")],
      { projectSaved: true },
    );
    expect(s[4]).toMatchObject({ phase: "retro", versions: 2, reviewed: true, unlocked: true });
    expect(s[4].latest?.body).toBe("新しい");
    // 最新の版（e2）はまだレビューを受けていない
    expect(s[4].changedSinceReview).toBe(true);
    expect(phaseStatusLabel(s[4])).toBe("直した版はレビュー前");
    // 振り返りがあっても、実装の前のフェーズの鍵は変わらない
    expect(s.slice(0, 4).map((x) => x.unlocked)).toEqual([true, false, false, false]);
  });
});

describe("remainingDaysLabel", () => {
  // 2026-12-09 の日本時間（UTC では 12/08 15:00 以降）
  const now = new Date("2026-12-09T03:00:00Z");
  test("残り日数", () => {
    expect(remainingDaysLabel("2026-12-19", now)).toBe("残り 10 日");
    expect(remainingDaysLabel("2026-12-09", now)).toBe("残り 0 日");
  });
  test("未設定", () => {
    expect(remainingDaysLabel(null, now)).toBe("未設定");
  });
  test("過ぎていれば", () => {
    expect(remainingDaysLabel("2026-12-07", now)).toBe("目標の終了日を 2 日過ぎています");
  });
});

describe("nextStepAfter", () => {
  test("次のフェーズへ。タスク分解のあとは実装", () => {
    expect(nextStepAfter("plan")).toEqual({ kind: "phase", phase: "requirements" });
    expect(nextStepAfter("design")).toEqual({ kind: "phase", phase: "tasks" });
    expect(nextStepAfter("tasks")).toEqual({ kind: "project", href: "/development/project" });
  });
  test("振り返りのあとはホーム", () => {
    expect(nextStepAfter("retro")).toEqual({ kind: "home", href: "/" });
  });
});

describe("nextStepLink", () => {
  const titleOf = (id: string) => ({ requirements: "要件定義", tasks: "タスク分解" })[id] ?? id;
  test("次のフェーズ・実装・ホームへのリンク（ページの上とレビューの下で同じものを出す）", () => {
    expect(nextStepLink("plan", titleOf)).toEqual({ href: "/development/requirements", label: "次は要件定義へ" });
    expect(nextStepLink("tasks", titleOf)).toEqual({ href: "/development/project", label: "次は実装へ" });
    expect(nextStepLink("retro", titleOf)).toEqual({ href: "/", label: "ホームへ戻る" });
  });
  test("フェーズの名前は、ふだんはフェーズの YAML から読む", () => {
    expect(nextStepLink("plan").label).toMatch(/^次は.+へ$/);
  });
});

describe("reviewFirstLink", () => {
  const titleOf = (id: string) => ({ plan: "企画", tasks: "タスク分解" })[id] ?? id;
  test("実装の前で、まだレビューを受けていない最初のフェーズへ案内する", () => {
    expect(reviewFirstLink(phaseStatuses([], []), titleOf)).toEqual({
      href: "/development/plan",
      text: "先に企画のレビューを受けましょう",
      label: "企画へ",
    });
  });
  test("タスク分解までレビュー済みなら、何も出さない", () => {
    const ids = ["plan", "requirements", "design", "tasks"] as const;
    const done = phaseStatuses(
      ids.map((p, i) => art(`a${i}`, p, "2026-12-09T00:00:00.000Z")),
      ids.map((p, i) => rev(`r${i}`, `a${i}`, p, "ok")),
    );
    expect(reviewFirstLink(done, titleOf)).toBeNull();
  });
});

describe("canWriteRetro", () => {
  function client(result: { data: unknown; error: unknown }) {
    const calls: unknown[][] = [];
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "limit"]) {
      builder[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (r: unknown) => unknown) => Promise.resolve(result).then(resolve);
    const from = (table: string) => {
      calls.push(["from", table]);
      return builder;
    };
    return { calls, supabase: { from } as unknown as Parameters<typeof canWriteRetro>[0] };
  }

  test("自分の版が1つでもあれば true", async () => {
    const c = client({ data: [{ id: "v1" }], error: null });
    expect(await canWriteRetro(c.supabase, "user-1")).toBe(true);
    expect(c.calls).toContainEqual(["from", "project_versions"]);
    expect(c.calls).toContainEqual(["eq", "user_id", "user-1"]);
  });

  test("無ければ false", async () => {
    expect(await canWriteRetro(client({ data: [], error: null }).supabase, "user-1")).toBe(false);
    expect(await canWriteRetro(client({ data: null, error: null }).supabase, "user-1")).toBe(false);
  });

  test("読めなければ例外", async () => {
    await expect(canWriteRetro(client({ data: null, error: { message: "boom" } }).supabase, "user-1")).rejects.toThrow(
      "project_versions",
    );
  });
});

describe("レビューのあとに直したとき", () => {
  const A = (n: number) => `2026-12-1${n}T00:00:00.000Z`;

  test("最新の版が最新のレビューの版でなければ changedSinceReview、次の段階は閉じない", () => {
    const s = phaseStatuses([art("p1", "plan", A(0)), art("p2", "plan", A(2))], [rev("r1", "p1", "plan", "ok")]);
    expect(s[0]).toMatchObject({ reviewed: true, changedSinceReview: true });
    expect(phaseStatusLabel(s[0])).toBe("直した版はレビュー前");
    expect(s[1].unlocked).toBe(true);
  });

  test("直した版のレビューを受ければ、レビュー済みに戻る", () => {
    const s = phaseStatuses(
      [art("p1", "plan", A(0)), art("p2", "plan", A(2))],
      [rev("r1", "p1", "plan", "ok"), { ...rev("r2", "p2", "plan", "ok"), created_at: A(3) }],
    );
    expect(s[0].changedSinceReview).toBe(false);
    expect(phaseStatusLabel(s[0])).toBe("レビュー済み");
  });

  test("レビュー前に保存を重ねただけなら changedSinceReview ではない", () => {
    const s = phaseStatuses([art("p1", "plan", A(0)), art("p2", "plan", A(2))], []);
    expect(s[0].changedSinceReview).toBe(false);
    expect(phaseStatusLabel(s[0])).toBe("保存済み");
  });

  test("changedBefore: この段階を保存したあとに直された前の段階を、順に返す", () => {
    const s = phaseStatuses(
      [art("p", "plan", A(5)), art("q", "requirements", A(1)), art("d", "design", A(6)), art("t", "tasks", A(4))],
      [],
    );
    expect(changedBefore(s, "tasks")).toEqual(["plan", "design"]);
    expect(changedBefore(s, "design")).toEqual([]);
    expect(changedBefore(s, "requirements")).toEqual(["plan"]);
    expect(changedBefore(s, "plan")).toEqual([]);
  });

  test("changedBefore: この段階に版が無いとき・振り返りでは空", () => {
    const s = phaseStatuses([art("p", "plan", A(5)), art("e", "retro", A(1))], [], { projectSaved: true });
    expect(changedBefore(s, "requirements")).toEqual([]);
    expect(changedBefore(s, "retro")).toEqual([]);
  });
});
