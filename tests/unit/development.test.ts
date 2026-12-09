import { describe, expect, test } from "vitest";
import {
  nextPhase,
  nextStepAfter,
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
    expect(s.map((x) => x.phase)).toEqual(["plan", "requirements", "design", "tasks"]);
    expect(s.map((x) => x.unlocked)).toEqual([true, false, false, false]);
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
    expect(remainingDaysLabel("2026-12-07", now)).toBe("目標日を 2 日過ぎています");
  });
});

describe("nextStepAfter", () => {
  test("次のフェーズへ。タスク分解のあとは実装", () => {
    expect(nextStepAfter("plan")).toEqual({ kind: "phase", phase: "requirements" });
    expect(nextStepAfter("design")).toEqual({ kind: "phase", phase: "tasks" });
    expect(nextStepAfter("tasks")).toEqual({ kind: "project", href: "/development/project" });
  });
});
