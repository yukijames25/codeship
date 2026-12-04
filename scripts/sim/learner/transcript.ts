import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../paths";
import { LEARNER_TOOLS } from "./claude-args";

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
export function checkInit(event: unknown, repo: string = REPO_ROOT): string[] {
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
  if (typeof event.model !== "string" || !event.model.includes("sonnet")) {
    problems.push(`モデルが sonnet ではありません: ${String(event.model)}`);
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
  if (/;|&&|\|\||\n/.test(command)) return "命令をつないでいる（; && || 改行）";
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

function checkToolUse(name: string, input: Record<string, unknown>, workDir: string): Violation | null {
  const inputText = name === "Bash" ? String(input.command ?? "") : JSON.stringify(input);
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

/** assistant の tool_use と、断られた tool_result を数える。違反が1件でもあれば valid は false。 */
export function scanTranscript(
  lines: string[],
  workDir: string,
): { toolCalls: number; violations: Violation[]; denied: number; valid: boolean } {
  let toolCalls = 0;
  let denied = 0;
  const violations: Violation[] = [];
  for (const line of lines) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(event) || !isRecord(event.message) || !Array.isArray(event.message.content)) continue;
    for (const block of event.message.content) {
      if (!isRecord(block)) continue;
      if (event.type === "assistant" && block.type === "tool_use") {
        toolCalls += 1;
        const found = checkToolUse(String(block.name), isRecord(block.input) ? block.input : {}, workDir);
        if (found) violations.push(found);
      } else if (event.type === "user" && block.type === "tool_result" && block.is_error === true) {
        if (DENIED_TEXT.test(resultText(block.content))) denied += 1;
      }
    }
  }
  return { toolCalls, violations, denied, valid: violations.length === 0 };
}
