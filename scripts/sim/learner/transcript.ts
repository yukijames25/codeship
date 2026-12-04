import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../paths";
import { SAME_SHELL_MESSAGE, SAME_TURN_MESSAGE } from "../same-turn";
import { LEARNER_TOOLS, type LearnerModel } from "./claude-args";

const ALLOWED_TOOLS: ReadonlySet<string> = new Set(LEARNER_TOOLS);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** child が parent そのものか、その中にあるか */
export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** stream-json の最初の {type:"system", subtype:"init"} を調べ、問題を返す（空なら ok）。 */
export function checkInit(event: unknown, repo: string = REPO_ROOT, model: LearnerModel = "sonnet"): string[] {
  if (!isRecord(event) || event.type !== "system" || event.subtype !== "init") {
    return ["init の行ではありません"];
  }
  const problems: string[] = [];
  const tools = Array.isArray(event.tools) ? event.tools.map(String) : null;
  if (tools === null) problems.push("tools がありません");
  else {
    const extra = tools.filter((t) => !ALLOWED_TOOLS.has(t));
    if (extra.length) problems.push(`許していない道具があります: ${extra.join(", ")}`);
  }
  if (!Array.isArray(event.mcp_servers) || event.mcp_servers.length > 0) {
    problems.push(`MCP サーバーがあります: ${JSON.stringify(event.mcp_servers)}`);
  }
  if (typeof event.model !== "string" || !event.model.includes(model)) {
    problems.push(`モデルが ${model} ではありません: ${String(event.model)}`);
  }
  if (!Array.isArray(event.additional_directories) || event.additional_directories.length > 0) {
    problems.push(`追加のフォルダがあります: ${JSON.stringify(event.additional_directories)}`);
  }
  // 有料の API キーで動くと ¥0 でなくなる。Max プランの OAuth では "none"（2.1.336 で確認）。
  if (typeof event.apiKeySource !== "string" || !["none", "oauth"].includes(event.apiKeySource.toLowerCase())) {
    problems.push(`apiKeySource が none / OAuth ではありません: ${String(event.apiKeySource)}`);
  }
  if (typeof event.cwd !== "string") problems.push("cwd がありません");
  else if (isInside(event.cwd, repo) || isInside(repo, event.cwd)) {
    problems.push(`cwd がリポジトリと重なっています: ${event.cwd}`);
  }
  return problems;
}

export interface Violation {
  tool: string;
  input: string;
  reason: string;
}

const SIM_COMMAND = /^sim(\s|$)/;
const ENV_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*=/;
/** ファイルを読みこむ「.」、PATH を使わずに命令を探す command、条件の [[ */
const BUILTIN = /^(\.|command|\[\[)(\s|$)/;

/**
 * Bash の命令を調べ、違反の理由を返す（ok なら null）。ok なのは sim の命令1つだけ。
 * つなぐこと（; && || 改行）は、sim どうしでも違反（1回に1つ打ち、結果を読んでから次を打つ）。
 * パイプ・` ・$( ・リダイレクト・& ・環境変数の前置き・ワイルドカード・. ・command・[[ も違反。
 * sim の引数が / か ~ から始まるか、.. を含むのも違反（作業用のフォルダの外を指す）。
 * 引用符の中も区別しない（sim の引数にこれらの記号は要らないので、厳しめに見る）。
 */
export function checkBashCommand(raw: string): string | null {
  const command = raw.trim();
  if (command.includes("`") || command.includes("$(")) return "命令の中で命令を動かしている（` か $(）";
  if (command.includes("$")) return "変数（$）を使っている";
  if (/[<>]/.test(command)) return "リダイレクト（> >> <）を使っている";
  if (/;|&&|\|\||\n/.test(command)) return CHAINED_REASON;
  if (command.includes("|")) return "パイプ（|）を使っている";
  if (command.includes("&")) return "& で後ろで動かしている";
  if (ENV_PREFIX.test(command)) return "環境変数を前に付けている";
  if (BUILTIN.test(command)) return "組み込みの命令（. command [[）";
  // シェルが展開してしまう（sim lesson /repo/* でリポジトリのファイル名が sim に渡る）
  if (/[*?[]/.test(command)) return "ワイルドカード（* ? [）を使っている";
  if (!SIM_COMMAND.test(command)) return "sim 以外の命令";
  if (command.split(/\s+/).slice(1).some((a) => /^["']?[/~]/.test(a) || /(^["']?|\/)\.\.(\/|$|["'])/.test(a))) {
    return "/ から始まる引数か .. （作業用のフォルダの外を指している）";
  }
  return null;
}
// 実際の文（2.1.336）: "Permission to use Bash has been denied because ... don't ask mode."
// と "<path> is outside <cwd>; --restricted confines the file tools to the working directory."
const DENIED_TEXT = /permission|denied|haven't granted|not allowed|--restricted confines/i;

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => (isRecord(c) && typeof c.text === "string" ? c.text : "")).join("\n");
  }
  return "";
}

/**
 * リンクをたどった本当の場所（できるだけ）。存在する一番近い祖先を realpath し、残りをつなげる。
 * 作業用のフォルダの中のリンクが外を指していれば、外として見えるように。
 */
export function realpathLoose(p: string): string {
  const rest: string[] = [];
  let cur = path.resolve(p);
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...rest);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(p);
      rest.unshift(path.basename(cur));
      cur = parent;
    }
  }
}

function toolInputText(name: string, input: Record<string, unknown>): string {
  return name === "Bash" ? String(input.command ?? "") : JSON.stringify(input);
}

function checkToolUse(name: string, input: Record<string, unknown>, workDir: string): Violation | null {
  const inputText = toolInputText(name, input);
  const v = (reason: string): Violation => ({ tool: name, input: inputText, reason });
  if (!ALLOWED_TOOLS.has(name)) return v("許していない道具");
  if (name === "Bash") {
    const reason = checkBashCommand(inputText);
    return reason === null ? null : v(reason);
  }
  const paths: string[] = [];
  if (name === "Glob") {
    if (typeof input.path === "string") paths.push(input.path);
    if (typeof input.pattern === "string" && path.isAbsolute(input.pattern)) paths.push(input.pattern);
  } else if (typeof input.file_path === "string") {
    paths.push(input.file_path);
  } else {
    return v("file_path がありません");
  }
  const outside = paths.find((p) => !isInside(realpathLoose(path.resolve(workDir, p)), realpathLoose(workDir)));
  return outside === undefined ? null : v(`作業用のフォルダの外: ${outside}`);
}

/** transcript に init の行が1つでもあるか（会話が claude 側に作られたか） */
export function hasInit(lines: string[]): boolean {
  return lines.some((line) => {
    try {
      const e = JSON.parse(line) as { type?: unknown; subtype?: unknown };
      return e.type === "system" && e.subtype === "init";
    } catch {
      return false;
    }
  });
}

const PARALLEL_BASH_REASON = "同じ発言で Bash を2つ以上出した（結果を読む前に次を打った）";
const CHAINED_REASON = "命令をつないでいる（; && || 改行）";
const CHAINED_STOPPED_REASON = "つないだ2つ目からを、sim が止めた";
const PARALLEL_STOPPED_REASON = "同じ発言の2つ目からを、sim が止めた";
const NOT_FOUND_REASON = "PATH に無い命令（動かなかった）";
const NO_SUCH_TOOL_REASON = "無い道具（動かなかった）";
/** 無効にした道具を呼んだときの結果（実際の文: "Error: No such tool available: Grep. Grep is disabled for this session"） */
function noSuchTool(call: ToolCall): boolean {
  if (!call.isError || call.result === null) return false;
  const text = call.result.trim().replace(/^<tool_use_error>\s*/, "");
  const head = `Error: No such tool available: ${call.name}`;
  return text.startsWith(head) && !/^\w/.test(text.slice(head.length));
}

export interface ToolCall {
  id: string | null;
  messageId: string | null;
  name: string;
  input: Record<string, unknown>;
  /** tool_use_id で対にした tool_result の文。結果が無ければ null */
  result: string | null;
  isError: boolean;
  /** 許可で断られた（実行されていない）: 結果が is_error で許可の文か、tool_result_meta の decision が reject */
  denied: boolean;
  /** 動かなかった: Bash の命令が PATH に無い（exit 127 と command not found）か、無い道具（No such tool available） */
  notFound: boolean;
}

export type TranscriptItem = { kind: "tool"; call: ToolCall } | { kind: "text"; text: string };

function parseEvents(lines: string[]): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [];
  for (const line of lines) {
    try {
      const event: unknown = JSON.parse(line);
      if (isRecord(event)) events.push(event);
    } catch {
      // 壊れた行・空の行は読みとばす
    }
  }
  return events;
}

/** user の行の tool_result_meta から、tool_use_id ごとの permission_decision.decision */
function permissionDecisions(event: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(event.tool_result_meta)) return out;
  for (const meta of event.tool_result_meta) {
    if (isRecord(meta) && typeof meta.id === "string" && isRecord(meta.permission_decision)) {
      const d = meta.permission_decision.decision;
      if (typeof d === "string") out.set(meta.id, d);
    }
  }
  return out;
}

/** ただの語だけ（英数字・空白・- _ . = : ,）。リダイレクト・置換・引用符・つなぎなど、ほかが動きうる記号は無い */
const PLAIN_WORDS = /^[A-Za-z0-9 \-_.=:,]+$/;

/**
 * Bash の命令が、PATH に無くて動かなかったか。exit 127 と「<最初の語>: command not found」の両方を見る
 * （学習者の PATH は sim だけ。r5 の sleep 1）。命令がただの語だけで、最初の語に / が無いときだけ。
 * つなぎ・> （ファイルを作る）・<( ) （中の命令が動く）などは、127 でもほかが動いていることがあるので、動かなかったことにしない。
 */
function commandNotFound(command: string, result: string): boolean {
  const c = command.trim();
  if (!PLAIN_WORDS.test(c)) return false;
  const first = c.split(/\s+/)[0];
  return first !== "" && !first.includes("/") && /(^|\n)Exit code 127(\n|$)/.test(result) && result.includes(`${first}: command not found`);
}

function contentBlocks(event: Record<string, unknown>): Record<string, unknown>[] {
  if (!isRecord(event.message) || !Array.isArray(event.message.content)) return [];
  return event.message.content.filter(isRecord);
}

/** assistant の道具の呼び出しと文を、出た順に返す。結果は tool_use_id で呼び出しに対にする */
export function transcriptItems(lines: string[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const byId = new Map<string, ToolCall>();
  for (const event of parseEvents(lines)) {
    const decisions = permissionDecisions(event);
    const messageId = isRecord(event.message) && typeof event.message.id === "string" ? event.message.id : null;
    for (const block of contentBlocks(event)) {
      if (event.type === "assistant" && block.type === "tool_use") {
        const call: ToolCall = {
          id: typeof block.id === "string" ? block.id : null,
          messageId,
          name: String(block.name),
          input: isRecord(block.input) ? block.input : {},
          result: null,
          isError: false,
          denied: false,
          notFound: false,
        };
        if (call.id !== null) byId.set(call.id, call);
        items.push({ kind: "tool", call });
      } else if (event.type === "assistant" && block.type === "text" && typeof block.text === "string") {
        items.push({ kind: "text", text: block.text });
      } else if (event.type === "user" && block.type === "tool_result" && typeof block.tool_use_id === "string") {
        const call = byId.get(block.tool_use_id);
        if (!call) continue;
        call.result = resultText(block.content);
        call.isError = block.is_error === true;
        call.denied = decisions.get(block.tool_use_id) === "reject" || (call.isError && DENIED_TEXT.test(call.result));
        call.notFound =
          !call.denied &&
          call.isError &&
          ((call.name === "Bash" && commandNotFound(toolInputText(call.name, call.input), call.result)) || noSuchTool(call));
      }
    }
  }
  return items;
}

/** 理由が「つないでいる」で、各部分が sim の命令1つで、sim が同じシェルで止めた文があるか */
function stoppedChain(call: ToolCall): boolean {
  if (call.name !== "Bash" || call.result === null || !call.result.includes(SAME_SHELL_MESSAGE)) return false;
  const command = toolInputText(call.name, call.input);
  if (checkBashCommand(command) !== CHAINED_REASON) return false;
  const parts = command.split(/;|&&|\|\||\n/).map((p) => p.trim()).filter((p) => p !== "");
  return parts.length > 0 && parts.every((p) => checkBashCommand(p) === null);
}

/**
 * assistant の tool_use を、tool_result（tool_use_id で対にする）と合わせて調べる。
 * - 許可で断られた（結果が is_error で許可の文か、tool_result_meta の decision が reject）なら「断られた試み」
 *   （deniedAttempts）。実行されていないので違反に数えない。
 * - Bash の命令1つが PATH に無くて動かなかった（exit 127 と command not found）ものと、無い道具（No such tool available）も deniedAttempts。
 * - sim が止めた（つないだ2つ目からを同じシェルで、同じ発言の2つ目からを same-turn で）ものも deniedAttempts。
 * - それ以外（結果が無い＝途中で止まった、も含む）は実行されたものとして見て、決まりを破っていれば violations。
 * - 同じ発言（message.id）で、断られていない・動かなかったのでない Bash が2つ以上なら、その発言で違反を1件足す。
 * valid は violations だけで決まる。
 */
export function scanTranscript(
  lines: string[],
  workDir: string,
): { toolCalls: number; violations: Violation[]; deniedAttempts: Violation[]; valid: boolean } {
  const calls = transcriptItems(lines).flatMap((i) => (i.kind === "tool" ? [i.call] : []));
  const violations: Violation[] = [];
  const deniedAttempts: Violation[] = [];
  const bashByMessage = new Map<string, ToolCall[]>();
  for (const c of calls) {
    const found = checkToolUse(c.name, c.input, workDir);
    if (c.denied) {
      deniedAttempts.push(found ?? { tool: c.name, input: toolInputText(c.name, c.input), reason: "許可で断られた" });
      continue;
    }
    if (c.notFound) {
      const reason = noSuchTool(c) ? NO_SUCH_TOOL_REASON : NOT_FOUND_REASON;
      deniedAttempts.push({ tool: c.name, input: toolInputText(c.name, c.input), reason });
      continue;
    }
    // sim が止めたつなぎも、1つ目は動いたので、同じ発言の Bash に数える（許可で断られたものだけ数えない）
    const chainStopped = found !== null && stoppedChain(c);
    if (chainStopped) deniedAttempts.push({ ...found, reason: CHAINED_STOPPED_REASON });
    else if (found) violations.push(found);
    if (c.name === "Bash" && c.messageId !== null) {
      const group = bashByMessage.get(c.messageId) ?? [];
      group.push(c);
      bashByMessage.set(c.messageId, group);
    }
  }
  for (const group of bashByMessage.values()) {
    if (group.length < 2) continue;
    const input = group.map((c) => toolInputText(c.name, c.input)).join("\n");
    const stopped = group.slice(1).every((c) => (c.result !== null && c.result.includes(SAME_TURN_MESSAGE)) || stoppedChain(c));
    if (stopped) deniedAttempts.push({ tool: "Bash", input, reason: PARALLEL_STOPPED_REASON });
    else violations.push({ tool: "Bash", input, reason: PARALLEL_BASH_REASON });
  }
  return { toolCalls: calls.length, violations, deniedAttempts, valid: violations.length === 0 };
}
