import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveItemId, type LearnerStatus } from "./learner/run-learner";
import { loadSimContent, type SimContent } from "./content";
import { isSlipKey } from "./inject";
import { REPO_ROOT } from "./paths";
import { SAME_TURN_MS, gapStats } from "./same-turn";
import { fixedWithoutRead, noticeSuspicions, reflectionsBeforeResult, type NoticeSuspicion } from "./transcript-checks";
import { provenanceMarks, type ProvenanceMark } from "./provenance";
import { REFUSAL_KINDS, readJsonl, readState, type CommandRecord, type RefusalKind, type SubmissionRecord } from "./state";

// supervisor（と main のセッション）だけが使う。学習者（AI）には見せない。

const MAX_ATTEMPTS = 5;
/** 教材の1日・1人あたり、これを超えたら基準3は未達 */
const MAX_MENTOR_PER_DAY = 1;

export interface PersonaStats {
  persona: string;
  state: string;
  perAssignment: { id: string; attempts: number; fullAt: number | null; within5: boolean }[];
  mentorByDay: Record<number, number>;
  /** itemId から教材の日を引けなかったメンター記録の数。0 でなければ基準3は判定しない */
  mentorUnknownDay: number;
  offSyllabusSubmissions: number;
  /** 道具のまちがいで読めないファイルがあった提出の数（offSyllabus.unparsedInjected）。教材に無い印には数えない。古い記録には無い */
  unparsedInjectedSubmissions: number;
  violations: number;
  /** 許可で断られた試みの数（status.json の deniedAttempts。古い status.json は denied）。違反には数えない */
  deniedAttempts: number;
  /** 実行された違反（status.json の violations）が1件も無いか。status.json が無ければ false。false なら基準1は判定しない */
  valid: boolean;
  /** nudges.jsonl の行数（「続ける」の回数）。メンターのヒントとは別で、基準3には数えない */
  nudges: number;
  /** sim が関所で断った回数（commands.jsonl の refused） */
  refusals: Record<RefusalKind, number>;
  /** 前の sim との間（commands.jsonl の gapMs）。しきい値（SAME_TURN_MS）より短い回数と、以上の最小 */
  gaps: { below: number; minAbove: number | null };
  /** 道具が入れた ime のまちがい（全角）の数（commands.jsonl の injected の、うっかりでないもの）。学習者が打ったものではない */
  imeInjected: number;
  /** そのうち、学習者が半角に直した場所の数（state.json の imeMistakes の fixed） */
  imeFixed: number;
  /** imeFixed のうち、学習者がそのファイルを Read する前に、書き直して（Write・Edit）消したもの。transcript が無ければ null */
  imeFixedUnread: number | null;
  /** 道具が入れたうっかりの数（commands.jsonl の injected の、isSlipKey のもの）。全ペルソナ */
  slipsInjected: number;
  /** そのうち、学習者が直したうっかりの数（state.json の slips の fixed）。ime とちがい、3回目の提出からの直しも数える */
  slipsFixed: number;
  /** slipsFixed のうち、Read する前に書き直して消したもの。transcript が無ければ null */
  slipsFixedUnread: number | null;
  /** 読まずに書き直した（imeFixedUnread・slipsFixedUnread に数えた）まちがいの、課題 id と key。transcript が無ければ空 */
  fixedUnreadMarks: { assignmentId: string; key: string }[];
  /** 提出ごとの、それまでの sim の出力に無かった語（印の付いた提出だけ）。教材の外の知識かどうかは監督が決める */
  provenance: ProvenanceMark[];
  /** 入れたまちがいのファイルを、読む前に触れた疑い（transcript と commands.jsonl から） */
  noticeSuspicions: NoticeSuspicion[];
  /** コードを最後に書いたあと、その sim run の結果が出る前に reflection.txt を書いた課題 id */
  reflectionsBeforeResult: string[];
  /** notes.md の ## 見出しで、一覧の名前（id・タイトル）でないもの */
  notesHeadingMarks: string[];
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readWorkDir(file: string): string | null {
  const text = readText(file);
  if (text === null) return null;
  try {
    const v: unknown = JSON.parse(text);
    const w = typeof v === "object" && v !== null ? (v as { workDir?: unknown }).workDir : undefined;
    return typeof w === "string" && w !== "" ? w : null;
  } catch {
    return null;
  }
}

/** notes.md の ## 見出しのうち、resolveItemId で解説か課題の id が引けないもの（出た順、重ねない） */
export function notesHeadingMarks(notes: string, content: SimContent): string[] {
  const ids = new Set(content.course.flatMap((d) => d.items.map((i) => (i.kind === "lesson" ? i.lesson.id : i.assignment.id))));
  const out: string[] = [];
  for (const line of notes.split("\n")) {
    if (!line.startsWith("## ")) continue;
    const h = line.slice(3).trim();
    if (!ids.has(resolveItemId(h, content.course)) && !out.includes(h)) out.push(h);
  }
  return out;
}

const REFUSAL_LABELS: Record<RefusalKind, string> = {
  "submit-before-run": "提出の前の実行",
  "assignment-before-try": "課題の前の「動かしてみる」",
  "skim-limit": "流し読みの上限",
  "assignment-pass": "課題の合言葉",
  "submit-pass": "提出の合言葉",
  "same-shell": "同じシェルの2回目",
  "same-turn": "同じ発言の2つ目",
};

function hasOffSyllabus(r: SubmissionRecord): boolean {
  const o = r.offSyllabus;
  return !!o && (o.tags.length > 0 || o.cssProps.length > 0 || o.js.length > 0 || o.unparsed.length > 0);
}

export function collectStats(runDir: string, content: SimContent): PersonaStats[] {
  const dayOfItem = new Map<string, number>();
  for (const d of content.course) {
    for (const item of d.items) dayOfItem.set(item.kind === "lesson" ? item.lesson.id : item.assignment.id, d.day);
  }
  const assignmentIds = content.course.flatMap((d) => d.items.flatMap((i) => (i.kind === "assignment" ? [i.assignment.id] : [])));

  const personas = fs
    .readdirSync(runDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(runDir, e.name, "session.json")))
    .map((e) => e.name)
    .sort();

  return personas.map((persona) => {
    const dir = path.join(runDir, persona);
    const statusFile = path.join(dir, "status.json");
    // denied は計画7より前の status.json（断られた数だけ）
    const status = fs.existsSync(statusFile)
      ? (JSON.parse(fs.readFileSync(statusFile, "utf8")) as Partial<LearnerStatus> & { denied?: number })
      : null;
    const subs = readJsonl<SubmissionRecord>(path.join(dir, "submissions.jsonl"));
    const perAssignment = assignmentIds.map((id) => {
      const mine = subs.filter((s) => s.assignmentId === id);
      const full = mine.filter((s) => s.result.score === s.result.maxScore).map((s) => s.attempt);
      const fullAt = full.length ? Math.min(...full) : null;
      return {
        id,
        attempts: mine.reduce((m, s) => Math.max(m, s.attempt), 0),
        fullAt,
        within5: fullAt !== null && fullAt <= MAX_ATTEMPTS,
      };
    });
    const commands = readJsonl<CommandRecord>(path.join(dir, "commands.jsonl"));
    const injected = commands.flatMap((c) => c.injected ?? []);
    const state = readState(dir);
    const mentorByDay: Record<number, number> = {};
    let mentorUnknownDay = 0;
    const mentor = readJsonl<{ ts: string; itemId?: string; hint?: string }>(path.join(dir, "mentor.jsonl"));
    for (const m of mentor) {
      const day = m.itemId === undefined ? undefined : dayOfItem.get(resolveItemId(m.itemId, content.course));
      if (day !== undefined) mentorByDay[day] = (mentorByDay[day] ?? 0) + 1;
      else mentorUnknownDay += 1;
    }
    const transcript = readText(path.join(dir, "transcript.jsonl"));
    const workDir = readWorkDir(path.join(dir, "session.json"));
    const transcriptLines = transcript === null ? null : transcript.split("\n");
    const unread = transcriptLines && workDir ? fixedWithoutRead(transcriptLines, commands, workDir) : null;
    const fixedKey = (assignmentId: string, key: string) => `${assignmentId}\n${key}`;
    const imeFixedKeys = new Set(Object.entries(state.imeMistakes).flatMap(([id, m]) => m.fixed.map((k) => fixedKey(id, k))));
    const slipFixedKeys = new Set(Object.entries(state.slips).filter(([, m]) => m.fixed).map(([id, m]) => fixedKey(id, m.key)));
    const notes = readText(path.join(dir, "work", "notes.md"));
    return {
      persona,
      state: status?.state ?? "(status.json なし)",
      perAssignment,
      mentorByDay,
      mentorUnknownDay,
      offSyllabusSubmissions: subs.filter(hasOffSyllabus).length,
      unparsedInjectedSubmissions: subs.filter((r) => (r.offSyllabus?.unparsedInjected?.length ?? 0) > 0).length,
      violations: status?.violations?.length ?? 0,
      deniedAttempts: status?.deniedAttempts?.length ?? status?.denied ?? 0,
      // status.json が無ければ、違反を調べられていないので valid ではない。断られた試みは効かない
      valid: status === null ? false : (status.violations?.length ?? 0) === 0,
      nudges: readJsonl<unknown>(path.join(dir, "nudges.jsonl")).length,
      refusals: countRefusals(commands),
      gaps: gapStats(commands),
      imeInjected: injected.filter((m) => !isSlipKey(m.key)).length,
      imeFixed: Object.values(state.imeMistakes).reduce((n, m) => n + m.fixed.length, 0),
      imeFixedUnread: unread === null ? null : unread.filter((u) => imeFixedKeys.has(fixedKey(u.assignmentId, u.key))).length,
      fixedUnreadMarks: (unread ?? []).filter((u) => imeFixedKeys.has(fixedKey(u.assignmentId, u.key)) || slipFixedKeys.has(fixedKey(u.assignmentId, u.key))),
      slipsInjected: injected.filter((m) => isSlipKey(m.key)).length,
      slipsFixed: Object.values(state.slips).filter((m) => m.fixed).length,
      slipsFixedUnread: unread === null ? null : unread.filter((u) => slipFixedKeys.has(fixedKey(u.assignmentId, u.key))).length,
      provenance: provenanceMarks(
        subs,
        commands,
        mentor.flatMap((m) => (typeof m.hint === "string" ? [{ ts: m.ts, hint: m.hint }] : [])),
      ),
      noticeSuspicions: transcriptLines && workDir ? noticeSuspicions(transcriptLines, commands, workDir) : [],
      reflectionsBeforeResult: transcriptLines && workDir ? reflectionsBeforeResult(transcriptLines, workDir) : [],
      notesHeadingMarks: notes === null ? [] : notesHeadingMarks(notes, content),
    };
  });
}

function countRefusals(commands: CommandRecord[]): Record<RefusalKind, number> {
  const out = Object.fromEntries(REFUSAL_KINDS.map((k) => [k, 0])) as Record<RefusalKind, number>;
  for (const c of commands) if (c.refused !== undefined && Object.hasOwn(out, c.refused)) out[c.refused] += 1;
  return out;
}

function bar1(stats: PersonaStats[]): string {
  if (stats.length === 0) return "未達（ペルソナの記録がない）";
  // 道具のルールを破ったペルソナの結果は、数えない
  const invalid = stats.filter((s) => !s.valid).map((s) => s.persona);
  const bad = stats
    .filter((s) => s.valid)
    .flatMap((s) => s.perAssignment.filter((p) => !p.within5).map((p) => `${s.persona}/${p.id}`));
  const invalidNote = invalid.length ? `道具のルール違反があり判定しないペルソナ: ${invalid.join(", ")}` : "";
  if (bad.length) return `未達（${bad.length} 件: ${bad.join(", ")}${invalidNote ? `。${invalidNote}` : ""}）`;
  if (invalidNote) return `未判定（${invalidNote}）`;
  return "達成";
}

function bar3(stats: PersonaStats[]): string {
  const bad = stats.flatMap((s) =>
    Object.entries(s.mentorByDay)
      .filter(([, n]) => n > MAX_MENTOR_PER_DAY)
      .map(([day, n]) => `${s.persona} の ${day} 日目 ${n} 回`),
  );
  if (stats.length === 0) return "未達（ペルソナの記録がない）";
  const unknown = stats.filter((s) => s.mentorUnknownDay > 0).map((s) => `${s.persona} ${s.mentorUnknownDay} 件`);
  const unknownNote = unknown.length ? `日が不明なメンター記録: ${unknown.join(", ")}` : "";
  if (bad.length) return `未達（${[...bad, ...(unknownNote ? [unknownNote] : [])].join(", ")}）`;
  if (unknownNote) return `未判定（${unknownNote}。mentor.jsonl の itemId を見て、日を決めてください）`;
  return "達成";
}

/** 「全角 N か所（読んで直した A・読まずに書き直した B・残った C）」。transcript が無ければ（unread が null）、今までの「直した」1つの数 */
function injectedText(label: string, unit: string, injected: number, fixed: number, unread: number | null, left = "残った"): string {
  if (unread === null) return `${label} ${injected} ${unit}（直した ${fixed}）`;
  return `${label} ${injected} ${unit}（読んで直した ${fixed - unread}・読まずに書き直した ${unread}・${left} ${injected - fixed}）`;
}

function provenanceLine(m: ProvenanceMark): string {
  const parts = [
    ...(m.code.length ? [`コード ${m.code.join(" ")}`] : []),
    ...(m.reflection.length ? [`考察 ${m.reflection.join(" ")}`] : []),
  ];
  return `  - ${m.assignmentId} #${m.attempt}: ${parts.join("、")}`;
}

function table(stats: PersonaStats[]): string {
  return stats
    .map((s) => {
      const rows = s.perAssignment.map(
        (p) => `| ${p.id} | ${p.attempts} | ${p.fullAt ?? "-"} | ${p.within5 ? "はい" : "いいえ"} |`,
      );
      const mentor = [
        ...Object.entries(s.mentorByDay).map(([d, n]) => `${d} 日目 ${n}`),
        ...(s.mentorUnknownDay ? [`日が不明 ${s.mentorUnknownDay}`] : []),
      ].join(", ");
      const notices = s.noticeSuspicions.filter((n) => n.by !== "write-symptom");
      const symptomWrites = s.noticeSuspicions.filter((n) => n.by === "write-symptom");
      const mentorTotal = Object.values(s.mentorByDay).reduce((a, b) => a + b, 0) + s.mentorUnknownDay;
      return [
        `### ${s.persona}（${s.state}）`,
        "",
        "| 課題 | 提出回数 | 満点の回 | 5回以内 |",
        "| --- | --- | --- | --- |",
        ...rows,
        "",
        `- メンターのヒント: ${mentorTotal} 回${mentor ? `（${mentor}）` : ""}`,
        `- 続ける（continue）: ${s.nudges} 回（ヒントとは別。基準3には数えない）`,
        `- 断られた試み（許可で止まった・PATH に無くて動かなかった。違反には数えない）: ${s.deniedAttempts} 件`,
        `- sim に断られた命令: ${REFUSAL_KINDS.map((k) => `${REFUSAL_LABELS[k]} ${s.refusals[k]} 回`).join("、")}`,
        `- 前の sim との間: ${SAME_TURN_MS}ms 未満 ${s.gaps.below} 回、${SAME_TURN_MS}ms 以上の最小 ${s.gaps.minAbove === null ? "-" : `${s.gaps.minAbove} ms`}（${SAME_TURN_MS}ms 未満は、同じ発言の2つ目の疑い）`,
        `- 道具が入れたまちがい: ${injectedText("全角", "か所", s.imeInjected, s.imeFixed, s.imeFixedUnread, "残った（2回目の提出までに直っていない）")}、${injectedText("うっかり", "件", s.slipsInjected, s.slipsFixed, s.slipsFixedUnread)}`,
        ...s.fixedUnreadMarks.map((u) => `  - 読まずに書き直した: ${u.assignmentId} ${u.key}`),
        `- 道具のまちがいで読めなかった提出: ${s.unparsedInjectedSubmissions} 提出（教材に無い印には数えない）`,
        `- 通知で知った疑い（入れたまちがいに、そのファイルを読む前に触れた）: ${notices.length} 件`,
        ...notices.map((n) => `  - ${n.assignmentId} ${n.key}（${n.by}）`),
        `- run の出力から書き直した（監督が確かめる）: ${symptomWrites.length} 件`,
        ...symptomWrites.map((n) => `  - ${n.assignmentId} ${n.key}（write（run の出力に症状あり。監督が確かめる））`),
        `- 結果の前に書いた考察: ${s.reflectionsBeforeResult.length} 課題${s.reflectionsBeforeResult.length ? `（${s.reflectionsBeforeResult.join("、")}）` : ""}`,
        `- notes の見出しで、一覧の名前でないもの: ${s.notesHeadingMarks.length}${s.notesHeadingMarks.length ? `（${s.notesHeadingMarks.map((h) => `「${h}」`).join("、")}）` : ""}`,
        `- 出どころの印（それまでの sim の出力に無かった語）: ${s.provenance.length} 提出`,
        ...s.provenance.map(provenanceLine),
      ].join("\n");
    })
    .join("\n\n");
}

export function renderSummary(stats: PersonaStats[], runId: string, mistakeStats: string): string {
  const template = fs.readFileSync(path.join(import.meta.dirname, "prompts/summary-template.md"), "utf8");
  const off = stats.map((s) => `- ${s.persona}: ${s.offSyllabusSubmissions} 提出`).join("\n");
  const vio = stats.map((s) => `- ${s.persona}: ${s.violations} 件`).join("\n");
  const values: Record<string, string> = {
    runId,
    bar1: bar1(stats),
    bar3: bar3(stats),
    table: table(stats),
    offSyllabus: off || "- （ペルソナなし）",
    violations: vio || "- （ペルソナなし）",
    mistakeStats: mistakeStats.trim() || "（なし）",
  };
  // 値の中の {{ を再び置き換えないよう、1回の走査で置き換える
  return template.replace(/\{\{(\w+)\}\}/g, (m, key: string) => values[key] ?? m);
}

export function writeSummary(
  root: string,
  runId: string,
  content: SimContent,
  mistakeStats: string,
  force: boolean,
): { ok: true; file: string } | { ok: false; message: string } {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) return { ok: false, message: `runId が使えません: ${runId}` };
  const runDir = path.join(root, "sim-runs", runId);
  if (!fs.existsSync(runDir)) return { ok: false, message: `${runDir} がありません` };
  const file = path.join(runDir, "summary.md");
  if (fs.existsSync(file) && !force) return { ok: false, message: `${file} があります。上書きするには --force` };
  fs.writeFileSync(file, renderSummary(collectStats(runDir, content), runId, mistakeStats));
  return { ok: true, file };
}

function main(argv: string[]): number {
  const force = argv.includes("--force");
  const args = argv.filter((a) => a !== "--force");
  if (args.length !== 1) {
    process.stderr.write("使い方: npm run sim:summary -- <runId> [--force]\n");
    return 2;
  }
  const stats = spawnSync("npm", ["run", "--silent", "mistakes:stats"], { cwd: REPO_ROOT, encoding: "utf8" });
  const raw = `${stats.stdout ?? ""}${stats.stderr ?? ""}`;
  // 失敗したときは、エラーの文を件数として埋め込まない
  const mistakeStats = stats.status === 0 ? raw : `（mistakes:stats が失敗しました: 終了コード ${String(stats.status)}）\n${raw}`;
  const result = writeSummary(REPO_ROOT, args[0], loadSimContent(REPO_ROOT), mistakeStats, force);
  if (!result.ok) {
    process.stderr.write(result.message + "\n");
    return 1;
  }
  process.stdout.write(`${result.file}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2));
}
