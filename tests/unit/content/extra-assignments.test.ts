import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { checkExtraLessonRefs, findLesson, getLesson, loadAllLessons, loadExtraLessons } from "@/lib/content/lesson";
import {
  AssignmentFileError,
  findAssignment,
  getAssignment,
  loadAllAssignments,
  loadExtraAssignments,
} from "@/lib/content/load";
import { assignmentFileSchema } from "@/lib/content/schema";
import {
  buildCourse,
  extraAssignmentForLesson,
  extraRecommendLabel,
  lessonsBefore,
  nextAfterAssignment,
  nextAfterExtra,
  nextAfterLesson,
  nextLinkFor,
  nextLinkForAssignment,
  nextLinkForLesson,
} from "@/lib/course";
import { gradeSubmission } from "@/lib/grading/grade";
import { summarizeLearner } from "@/lib/mentor";
import { summarizeProgress, type SubmissionSummaryRow } from "@/lib/progress";
import { handleSubmission, type NewSubmissionRow, type SubmissionDeps } from "@/lib/submissions/handle";

/**
 * 発展課題（track: extra）の仕組みのテスト（設計書 2026-12-11 §5）。
 * 本物の content のうち必須だけをテスト用の一時ディレクトリに写し、そこへテスト用の発展課題を足して確かめる。
 * （本物の発展課題 ext-*.yaml・ext-*.md は写しません。並びや「次へ」をテスト用の3問だけで確かめるためです。）
 */

const REPO = path.join(__dirname, "..", "..", "..");

function extraYaml(id: string, afterDay: number, order: number, lesson: string): string {
  return [
    `id: ${id}`,
    `title: 発展${id}`,
    "track: extra",
    `after_day: ${afterDay}`,
    `day: ${afterDay}`,
    `order: ${order}`,
    "points: 10",
    "write_in: html",
    `lesson: ${lesson}`,
    "statement: 出費のカードを並べます",
    'reflection_prompt: "なぜそう書いたかを書いてください"',
    "starter:",
    '  html: ""',
    "criteria:",
    "  - {id: has-ul, condition: ul がある, deduct: 6, explain: 一覧には ul を使います, check: {type: html_has, selector: ul}}",
    "  - {id: reflection, condition: 考察が書けている, deduct: 4, explain: 考察を書きます, check: {type: ai}}",
    "",
  ].join("\n");
}

function extraLessonMd(id: string, day: number): string {
  return ["---", `id: ${id}`, `title: 発展の解説${id}`, `day: ${day}`, "order: 0", "summary: 要約", "track: extra", "---", "本文", ""].join(
    "\n",
  );
}

let root: string;
let withExtras: string;
let lessonsWithExtras: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "codeship-extra-"));
  withExtras = path.join(root, "content", "assignments");
  lessonsWithExtras = path.join(root, "content", "lessons");
  const coreOnly = (src: string) => !path.basename(src).startsWith("ext-");
  fs.cpSync(path.join(REPO, "content", "assignments"), withExtras, { recursive: true, filter: coreOnly });
  fs.cpSync(path.join(REPO, "content", "lessons"), lessonsWithExtras, { recursive: true, filter: coreOnly });
  // わざと必須と同じ day・order にして、必須の流れにまざらないことを確かめる
  fs.writeFileSync(path.join(withExtras, "ext-02-b.yaml"), extraYaml("ext-02-b", 8, 1, "ext-02-b"));
  fs.writeFileSync(path.join(withExtras, "ext-01-a.yaml"), extraYaml("ext-01-a", 8, 0, "ext-01-a"));
  fs.writeFileSync(path.join(withExtras, "ext-03-c.yaml"), extraYaml("ext-03-c", 1, 0, "ext-03-c"));
  fs.writeFileSync(path.join(lessonsWithExtras, "ext-01-a.md"), extraLessonMd("ext-01-a", 8));
  fs.writeFileSync(path.join(lessonsWithExtras, "ext-02-b.md"), extraLessonMd("ext-02-b", 8));
  fs.writeFileSync(path.join(lessonsWithExtras, "ext-03-c.md"), extraLessonMd("ext-03-c", 1));
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("スキーマ（track・after_day）", () => {
  const base = {
    id: "x",
    title: "t",
    day: 1,
    order: 0,
    points: 10,
    statement: "s",
    reflection_prompt: "r",
    write_in: "html",
    lesson: "l",
    starter: {},
    criteria: [{ id: "c", condition: "c", deduct: 1, explain: "e", check: { type: "ai" } }],
  };

  test("track を書かなければ core で、afterDay は無い", () => {
    const a = assignmentFileSchema.parse(base);
    expect(a.track).toBe("core");
    expect("afterDay" in a).toBe(false);
  });

  test("extra は after_day を afterDay にする", () => {
    const a = assignmentFileSchema.parse({ ...base, track: "extra", after_day: 8 });
    expect(a.track).toBe("extra");
    expect(a.afterDay).toBe(8);
  });

  test("extra で after_day が無ければエラー", () => {
    const r = assignmentFileSchema.safeParse({ ...base, track: "extra" });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("after_day");
  });

  test("core に after_day を書けばエラー", () => {
    expect(assignmentFileSchema.safeParse({ ...base, after_day: 3 }).success).toBe(false);
  });

  test("知らない track はエラー", () => {
    expect(assignmentFileSchema.safeParse({ ...base, track: "bonus", after_day: 3 }).success).toBe(false);
  });
});

describe("読み込み", () => {
  test("loadAllAssignments は必須だけ。発展課題を足しても本物と同じ並び", () => {
    const real = loadAllAssignments().map((a) => a.id);
    const core = loadAllAssignments(withExtras);
    expect(core.map((a) => a.id)).toEqual(real);
    expect(core.every((a) => a.track === "core")).toBe(true);
  });

  test("loadExtraAssignments は発展課題だけを after_day → order → id の順で", () => {
    expect(loadExtraAssignments(withExtras).map((a) => a.id)).toEqual(["ext-03-c", "ext-01-a", "ext-02-b"]);
  });

  test("いまの content には発展課題が無くても読める（空）", () => {
    expect(loadExtraAssignments(path.join(REPO, "content", "assignments"))).toEqual(
      loadExtraAssignments(),
    );
  });

  test("id で探すと、必須も発展も見つかる", () => {
    expect(findAssignment("ext-01-a", withExtras)?.track).toBe("extra");
    expect(findAssignment("js-01-loop", withExtras)?.track).toBe("core");
    expect(findAssignment("nope", withExtras)).toBeNull();
  });

  test("必須と発展で id が重なればエラー", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codeship-extra-dup-"));
    try {
      fs.writeFileSync(path.join(dir, "ext-01-a.yaml"), extraYaml("ext-01-a", 8, 0, "l"));
      fs.writeFileSync(path.join(dir, "ext-01-a.yml.yaml"), extraYaml("ext-01-a", 8, 0, "l"));
      expect(() => loadAllAssignments(dir)).toThrow(AssignmentFileError);
      expect(() => loadExtraAssignments(dir)).toThrow(/重複/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("解説: loadAllLessons は必須だけ、発展課題の解説は loadExtraLessons と id で見つかる", () => {
    const real = loadAllLessons().map((l) => l.id);
    expect(loadAllLessons(lessonsWithExtras).map((l) => l.id)).toEqual(real);
    expect(loadExtraLessons(lessonsWithExtras).map((l) => l.id).sort()).toEqual(["ext-01-a", "ext-02-b", "ext-03-c"]);
    expect(findLesson("ext-01-a", lessonsWithExtras)?.track).toBe("extra");
  });

  test("getAssignment・getLesson（課題ページ・提出・採点・考察の採点が使う）は発展課題も見つける", () => {
    vi.spyOn(process, "cwd").mockReturnValue(root);
    expect(getAssignment("ext-02-b")?.title).toBe("発展ext-02-b");
    expect(getAssignment("js-01-loop")?.id).toBe("js-01-loop");
    expect(getLesson("ext-02-b")?.track).toBe("extra");
    // 既定のディレクトリでも、必須だけ・発展だけに分かれる
    expect(loadAllAssignments().some((a) => a.track === "extra")).toBe(false);
    expect(loadExtraAssignments().map((a) => a.id)).toEqual(["ext-03-c", "ext-01-a", "ext-02-b"]);
  });
});

describe("必須の流れは発展課題があっても変わらない", () => {
  const realCourse = () =>
    buildCourse(loadAllAssignments(), loadAllLessons());
  const courseWithExtras = () => buildCourse(loadAllAssignments(withExtras), loadAllLessons(lessonsWithExtras));
  const flatIds = (c: ReturnType<typeof buildCourse>) =>
    c.flatMap((d) => d.items.map((i) => (i.kind === "lesson" ? i.lesson.id : i.assignment.id)));

  test("コースの日ごとの流れに発展課題・発展の解説が出ない", () => {
    const c = courseWithExtras();
    expect(flatIds(c)).toEqual(flatIds(realCourse()));
    expect(flatIds(c).some((id) => id.startsWith("ext-"))).toBe(false);
  });

  test("必須の「次へ」と「まず解説を読もう」が同じ", () => {
    const real = realCourse();
    const c = courseWithExtras();
    for (const a of loadAllAssignments()) {
      expect(nextAfterAssignment(c, a.id), a.id).toEqual(nextAfterAssignment(real, a.id));
      expect(lessonsBefore(c, a.id), a.id).toEqual(lessonsBefore(real, a.id));
    }
    for (const l of loadAllLessons()) {
      expect(nextAfterLesson(c, l.id), l.id).toEqual(nextAfterLesson(real, l.id));
    }
  });

  test("提出済みの数・次の課題・開発期の開始の案内（未提出の数）が、発展課題の提出で変わらない", () => {
    const core = loadAllAssignments(withExtras);
    const at = "2026-12-11T01:00:00.000Z";
    const row = (assignment_id: string, score = 10): SubmissionSummaryRow => ({
      assignment_id,
      score,
      max_score: 10,
      status: "graded",
      created_at: at,
    });
    const coreRows = [row(core[0].id), row(core[1].id)];
    const extraRows = [row("ext-01-a"), row("ext-02-b", 7), row("ext-03-c")];
    const before = summarizeProgress(core, coreRows);
    const after = summarizeProgress(core, [...coreRows, ...extraRows]);
    expect(after.submittedCount).toBe(before.submittedCount);
    expect(after.nextAssignmentId).toBe(before.nextAssignmentId);
    expect(Object.keys(after.byId)).toEqual(Object.keys(before.byId));
    // 開発期へ進むページの「未提出 n 課題」は assignments.length - submittedCount
    expect(core.length - after.submittedCount).toBe(core.length - before.submittedCount);

    // 発展課題を全部出しても、必須がすべて出ていなければ「次の課題」は残る
    const onlyExtras = summarizeProgress(core, extraRows);
    expect(onlyExtras.submittedCount).toBe(0);
    expect(onlyExtras.nextAssignmentId).toBe(core[0].id);

    // 発展課題のほうは別に数える（最高点を出すため）
    const extraById = summarizeProgress(loadExtraAssignments(withExtras), [...coreRows, ...extraRows]).byId;
    expect(extraById["ext-02-b"]).toMatchObject({ bestScore: 7, attempts: 1 });
    expect(extraById[core[0].id]).toBeUndefined();
  });

  test("メンター一覧の「提出済み n / N」に発展課題が入らない", () => {
    const core = loadAllAssignments(withExtras);
    const rows: SubmissionSummaryRow[] = [
      { assignment_id: core[0].id, score: 10, max_score: 10, status: "partial", created_at: "2026-12-10T00:00:00Z" },
    ];
    const extraRow: SubmissionSummaryRow = {
      assignment_id: "ext-01-a",
      score: 10,
      max_score: 10,
      status: "partial",
      created_at: "2026-12-11T00:00:00Z",
    };
    const before = summarizeLearner(core, rows, 0);
    const after = summarizeLearner(core, [...rows, extraRow], 0);
    expect(after).toEqual(before);
    expect(after.total).toBe(core.length);
    expect(after.pendingCount).toBe(1);
  });

  test("発展課題を渡すと、考察の保留と最後の活動には入り、「提出済み n / N」には入らない（D5・D9）", () => {
    const core = loadAllAssignments(withExtras);
    const extras = loadExtraAssignments(withExtras);
    const rows: SubmissionSummaryRow[] = [
      { assignment_id: core[0].id, score: 10, max_score: 10, status: "graded", created_at: "2026-12-05T00:00:00Z" },
      { assignment_id: "ext-01-a", score: 6, max_score: 10, status: "partial", created_at: "2026-12-11T00:00:00Z" },
    ];
    const r = summarizeLearner(core, rows, 0, undefined, extras);
    expect(r.submitted).toBe(1);
    expect(r.total).toBe(core.length);
    expect(r.pendingCount).toBe(1);
    expect(r.lastSubmittedAt).toBe("2026-12-11T00:00:00Z");
    expect(r.lastActivityAt).toBe("2026-12-11T00:00:00Z");
    // 発展課題を渡さなければ、これまでどおり必須だけを見る
    const coreOnly = summarizeLearner(core, rows, 0);
    expect(coreOnly.pendingCount).toBe(0);
    expect(coreOnly.lastActivityAt).toBe("2026-12-05T00:00:00Z");
  });

  test("発展課題の最新の提出が graded になれば、考察の保留から外れる", () => {
    const core = loadAllAssignments(withExtras);
    const extras = loadExtraAssignments(withExtras);
    const rows: SubmissionSummaryRow[] = [
      { assignment_id: "ext-01-a", score: 6, max_score: 10, status: "partial", created_at: "2026-12-10T00:00:00Z" },
      { assignment_id: "ext-01-a", score: 10, max_score: 10, status: "graded", created_at: "2026-12-11T00:00:00Z" },
    ];
    expect(summarizeLearner(core, rows, 0, undefined, extras).pendingCount).toBe(0);
  });
});

describe("発展課題の「次へ」（D4）", () => {
  test("次の発展課題へ。最後は課題一覧へ", () => {
    const extras = loadExtraAssignments(withExtras);
    expect(nextAfterExtra(extras, "ext-03-c")).toEqual({ kind: "assignment", id: "ext-01-a", title: "発展ext-01-a" });
    expect(nextAfterExtra(extras, "ext-01-a")?.id).toBe("ext-02-b");
    expect(nextAfterExtra(extras, "ext-02-b")).toBeNull();
    expect(nextLinkFor(nextAfterExtra(extras, "ext-02-b"))).toEqual({ href: "/assignments", label: "課題一覧へ" });
    expect(nextLinkFor(nextAfterExtra(extras, "ext-03-c"))).toEqual({
      href: "/assignments/ext-01-a",
      label: "次へ: 課題『発展ext-01-a』",
    });
  });

  test("発展課題は必須の nextAfterAssignment では見つからない（必須の流れに入らない）", () => {
    const c = buildCourse(loadAllAssignments(withExtras), loadAllLessons(lessonsWithExtras));
    expect(nextAfterAssignment(c, "ext-01-a")).toBeNull();
  });

  test("発展の解説の「次へ」は、その解説を指す発展課題", () => {
    const extras = loadExtraAssignments(withExtras);
    expect(extraAssignmentForLesson(extras, "ext-02-b")?.id).toBe("ext-02-b");
    expect(extraAssignmentForLesson(extras, "nope")).toBeNull();
  });

  test("課題ページの「次へ」: 発展課題は次の発展課題、最後は課題一覧（ホームではない）", () => {
    const extras = loadExtraAssignments(withExtras);
    const c = buildCourse(loadAllAssignments(withExtras), loadAllLessons(lessonsWithExtras));
    const a = findAssignment("ext-03-c", withExtras)!;
    expect(nextLinkForAssignment(a, c, extras)).toEqual({
      href: "/assignments/ext-01-a",
      label: "次へ: 課題『発展ext-01-a』",
    });
    const last = findAssignment("ext-02-b", withExtras)!;
    expect(nextLinkForAssignment(last, c, extras)).toEqual({ href: "/assignments", label: "課題一覧へ" });
    // コースを渡しても、必須の流れには入らない
    expect(nextLinkForAssignment(last, [], extras)).toEqual({ href: "/assignments", label: "課題一覧へ" });
  });

  test("課題ページの「次へ」: 必須の課題はコースの次へ、最後の必須はホームへ（発展課題があっても変わらない）", () => {
    const core = loadAllAssignments(withExtras);
    const extras = loadExtraAssignments(withExtras);
    const c = buildCourse(core, loadAllLessons(lessonsWithExtras));
    const flat = c.flatMap((d) => d.items);
    const lastCore = [...flat].reverse().find((i) => i.kind === "assignment");
    if (lastCore?.kind !== "assignment") throw new Error("必須の課題がありません");
    expect(nextLinkForAssignment(lastCore.assignment, c, extras)).toEqual({ href: "/", label: "ホームへ" });
    expect(nextLinkForAssignment(lastCore.assignment, c, [])).toEqual({ href: "/", label: "ホームへ" });
    const first = core[0];
    expect(nextLinkForAssignment(first, c, extras)).toEqual(nextLinkFor(nextAfterAssignment(c, first.id)));
    expect(nextLinkForAssignment(first, c, extras).href).not.toMatch(/ext-/);
  });

  test("解説ページの「次へ」: 発展の解説はその発展課題、必須の解説はコースの次", () => {
    const extras = loadExtraAssignments(withExtras);
    const c = buildCourse(loadAllAssignments(withExtras), loadAllLessons(lessonsWithExtras));
    const extraLesson = findLesson("ext-02-b", lessonsWithExtras)!;
    expect(nextLinkForLesson(extraLesson, c, extras)).toEqual({
      href: "/assignments/ext-02-b",
      label: "次へ: 課題『発展ext-02-b』",
    });
    expect(nextLinkForLesson({ id: "nope", track: "extra" }, c, extras)).toEqual({
      href: "/assignments",
      label: "課題一覧へ",
    });
    const coreLesson = loadAllLessons(lessonsWithExtras)[0];
    expect(nextLinkForLesson(coreLesson, c, extras)).toEqual(nextLinkFor(nextAfterLesson(c, coreLesson.id)));
    expect(nextLinkForLesson(coreLesson, c, extras).href).not.toMatch(/ext-/);
  });

  test("おすすめの文", () => {
    expect(extraRecommendLabel({ afterDay: 13, day: 13 })).toBe("おすすめ: 13日目のあと");
  });
});

describe("発展課題の提出と採点", () => {
  test("handleSubmission が発展課題を見つけて採点し、保存する", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const inserted: NewSubmissionRow[] = [];
    const deps: SubmissionDeps = {
      getAssignment,
      countTodaysSubmissions: async () => 0,
      insertSubmission: async (row) => {
        inserted.push(row);
        return { id: "sub-1", createdAt: "2026-12-11T05:00:00.000Z" };
      },
      now: () => new Date("2026-12-11T05:00:00.000Z"),
    };
    const res = await handleSubmission(deps, "user-1", {
      assignmentId: "ext-01-a",
      html: "<ul><li>昼ごはん 800円</li></ul>",
      css: "",
      js: "",
      reflection: "一覧なので ul にしました",
      run: { logs: [], errors: [], bodyText: "昼ごはん 800円", timedOut: false },
    });
    expect(res.status).toBe(201);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].assignment_id).toBe("ext-01-a");
    expect(inserted[0].max_score).toBe(10);
    expect(inserted[0].judgments.map((j) => [j.criterionId, j.status])).toEqual([
      ["has-ul", "ok"],
      ["reflection", "pending"],
    ]);
  });

  test("gradeSubmission は発展課題も必須と同じように採点する", () => {
    const a = findAssignment("ext-02-b", withExtras)!;
    const r = gradeSubmission(a, {
      html: "<p>なし</p>",
      css: "",
      js: "",
      reflection: "",
      run: { logs: [], errors: [], bodyText: "なし", timedOut: false },
    });
    expect(r.judgments.find((j) => j.criterionId === "has-ul")?.status).toBe("violated");
    expect(r.maxScore).toBe(10);
  });
});

describe("checkExtraLessonRefs（content:check）", () => {
  test("いまの本物の content では空", () => {
    expect(
      checkExtraLessonRefs(
        [...loadAllAssignments(), ...loadExtraAssignments()],
        [...loadAllLessons(), ...loadExtraLessons()],
      ),
    ).toEqual([]);
  });

  test("一時ディレクトリの発展課題と解説は正しくつながっている", () => {
    expect(
      checkExtraLessonRefs(
        [...loadAllAssignments(withExtras), ...loadExtraAssignments(withExtras)],
        [...loadAllLessons(lessonsWithExtras), ...loadExtraLessons(lessonsWithExtras)],
      ),
    ).toEqual([]);
  });

  test("必須が発展の解説を指す・指されない発展の解説・day のずれを見つける", () => {
    const core = loadAllAssignments(withExtras)[0];
    const extras = loadExtraAssignments(withExtras);
    const lessons = loadExtraLessons(lessonsWithExtras);
    const errors = checkExtraLessonRefs(
      [
        { ...core, lesson: "ext-01-a" },
        { ...extras[0], afterDay: 5 },
        ...extras.slice(1).filter((a) => a.id !== "ext-02-b"),
      ],
      lessons,
    );
    expect(errors.some((m) => m.includes(`必須の課題「${core.id}」`))).toBe(true);
    expect(errors.some((m) => m.includes("after_day（5）"))).toBe(true);
    expect(errors.some((m) => m.includes("解説「ext-02-b」を指す発展課題がありません"))).toBe(true);
  });
});
