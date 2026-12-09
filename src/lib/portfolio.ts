/**
 * ポートフォリオ（/portfolio）の中身を組み立てる。DB には触れない（画面と Markdown の書き出しで共有する）。
 */
import { todayInTokyo } from "@/lib/dates";
import { progressLabel } from "@/lib/screen-text";

/**
 * 載せるフェーズ（PHASE_IDS と同じ順と見出し）。
 * このモジュールはクライアントの書き出しボタンからも読むので、node:fs を使う @/lib/content/phase は import できない。
 * そのため文字列で持ち、PHASE_IDS・getPhase と一致することはテスト（tests/unit/portfolio.test.ts）で確かめる。
 */
export const PORTFOLIO_PHASES: readonly { id: string; title: string }[] = [
  { id: "plan", title: "企画" },
  { id: "requirements", title: "要件定義" },
  { id: "design", title: "設計" },
  { id: "tasks", title: "タスク分解" },
  { id: "retro", title: "振り返り" },
];

export const NOT_WRITTEN = "まだ書いていません";

export interface PortfolioArtifact {
  phase: string;
  body: string;
  created_at: string;
}

export interface PortfolioStumble {
  occurredOn: string;
  title: string;
  whatHappened: string;
  whatTried: string;
  externalAi: string;
  resolution: string;
  resolved: boolean;
}

export interface PortfolioScore {
  day: number;
  title: string;
  bestScore: number | null;
  maxScore: number;
  latestStatus: "graded" | "partial" | null;
  attempts: number;
}

export interface PortfolioData {
  displayName: string;
  /** 成果物（順番は問わない。フェーズごとに一番新しいものを使う） */
  artifacts: PortfolioArtifact[];
  /** 新しい順 */
  stumbles: PortfolioStumble[];
  /** 基礎期の課題（日の順） */
  scores: PortfolioScore[];
  /** 公開していなければ null */
  publicUrl: string | null;
  /** 保存した版の created_at（順番は問わない） */
  versionDates: string[];
  /** 書き出した日時 */
  now: Date;
}

export interface PortfolioPhaseView {
  id: string;
  title: string;
  /** 書いていなければ null */
  body: string | null;
  /** 最後に保存した日（YYYY/MM/DD、日本時間） */
  savedOn: string | null;
}

export const STUMBLE_FIELDS: readonly {
  key: "whatHappened" | "whatTried" | "externalAi" | "resolution";
  label: string;
}[] = [
  { key: "whatHappened", label: "何が起きた？" },
  { key: "whatTried", label: "何を試した？" },
  { key: "externalAi", label: "ChatGPT など外部のAIに聞いたこと" },
  { key: "resolution", label: "どう解決した？" },
];

function slashDate(iso: string): string {
  return todayInTokyo(new Date(iso)).replaceAll("-", "/");
}

/** フェーズごとの最新の成果物（PORTFOLIO_PHASES の順）。 */
export function latestArtifacts(artifacts: PortfolioArtifact[]): PortfolioPhaseView[] {
  return PORTFOLIO_PHASES.map(({ id, title }) => {
    let latest: PortfolioArtifact | null = null;
    for (const a of artifacts) {
      if (a.phase !== id) continue;
      if (!latest || Date.parse(a.created_at) > Date.parse(latest.created_at)) latest = a;
    }
    const body = latest && latest.body.trim() !== "" ? latest.body : null;
    return { id, title, body, savedOn: body && latest ? slashDate(latest.created_at) : null };
  });
}

/** 版の数と期間（最初の版の日〜最後の版の日、日本時間）。 */
export function versionSummary(versionDates: string[]): {
  count: number;
  period: string | null;
} {
  const times = versionDates.map((d) => Date.parse(d)).filter((t) => !Number.isNaN(t));
  if (times.length === 0) return { count: versionDates.length, period: null };
  const first = slashDate(new Date(Math.min(...times)).toISOString());
  const last = slashDate(new Date(Math.max(...times)).toISOString());
  return { count: versionDates.length, period: first === last ? first : `${first} 〜 ${last}` };
}

/** 基礎期の点数の「日」の表示（画面と書き出しで同じにする）。0日目は「はじめに」。 */
export function scoreDayLabel(day: number): string {
  return day === 0 ? "はじめに" : `${day}日目`;
}

/** 書き出すファイルの名前（日本時間の日付）。例: codeship-portfolio-20261209.md */
export function portfolioFileName(now: Date): string {
  return `codeship-portfolio-${todayInTokyo(now).replaceAll("-", "")}.md`;
}

// ---- Markdown ----

/** 1行の文字の中で、Markdown の記号として読まれる文字を \ で打ち消す。改行は空白にする。 */
export function escapeInline(text: string): string {
  return (
    text
      .replace(/\r\n?|\n/g, " ")
      .trim()
      // どこにあっても記号になる文字
      .replace(/[\\`*_[\]<>#|~&]/g, "\\$&")
      // 行頭だけで記号になるもの（箇条書き・番号付きの箇条書き・見出しの下線）
      .replace(/^([-+=])/, "\\$1")
      .replace(/^(\d+)([.)])/, "$1\\$2")
  );
}

/** 表のセル。記号を打ち消し、改行は <br> にする（セルの中で行が切れないように）。 */
export function escapeCell(text: string): string {
  return text
    .split(/\r\n?|\n/)
    .map((line) => escapeInline(line))
    .filter((line) => line !== "")
    .join("<br>");
}

/** 複数行の文（箇条書きの中に置く）。各行の記号を打ち消し、行末に \ を付けて改行を残す。 */
function escapeBlock(text: string, indent: string): string {
  return text
    .split(/\r\n?|\n/)
    .map((line) => escapeInline(line))
    .filter((line) => line !== "")
    .join(`\\\n${indent}`);
}

/**
 * 学習者が Markdown で書いた成果物を、書いたままの文としてコードブロックに入れる。
 * 中を Markdown として読ませると、閉じていないコードブロック・`<!--`・`<script` などが
 * 後ろの節（要件定義・つまずき記録…）まで飲み込んでしまうので、まるごと囲む。
 * 囲みのバッククォートは、本文の中のどのバッククォートの並びより長くする（本文の中で閉じられないように）。
 */
export function embedMarkdown(body: string): string {
  const text = body.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  const longest = (text.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}markdown\n${text}\n${fence}`;
}

/** ポートフォリオを1つの Markdown にする。 */
export function buildPortfolioMarkdown(p: PortfolioData): string {
  const out: string[] = [];
  const name = escapeInline(p.displayName);
  out.push(`# ${name ? `${name}さんの` : ""}ポートフォリオ`, "");
  out.push(`codeship で作ったアプリの記録です（${slashDate(p.now.toISOString())} に書き出し）`, "");
  out.push("企画から振り返りまでは、書いたままの文（Markdown）をコードブロックに入れています。", "");

  const versions = versionSummary(p.versionDates);
  out.push("## アプリ", "");
  out.push(`- 公開 URL: ${p.publicUrl ? `<${p.publicUrl}>` : "公開していません"}`);
  out.push(`- 保存した版: ${versions.count}個`);
  out.push(`- 期間: ${versions.period ?? "まだ保存した版がありません"}`, "");

  for (const phase of latestArtifacts(p.artifacts)) {
    out.push(`## ${phase.title}`, "");
    if (phase.body === null) {
      out.push(NOT_WRITTEN, "");
    } else {
      out.push(`最後に保存した日: ${phase.savedOn}`, "", embedMarkdown(phase.body), "");
    }
  }

  out.push("## つまずき記録", "");
  if (p.stumbles.length === 0) {
    out.push("まだ記録がありません", "");
  } else {
    for (const s of p.stumbles) {
      const state = s.resolved ? "" : "（未解決）";
      out.push(`### ${s.occurredOn.replaceAll("-", "/")} ${escapeInline(s.title)}${state}`, "");
      for (const { key, label } of STUMBLE_FIELDS) {
        const text = escapeBlock(s[key], "  ");
        out.push(`- ${label}: ${text || "（なし）"}`);
      }
      out.push("");
    }
  }

  out.push("## 基礎期の点数", "");
  if (p.scores.length === 0) {
    out.push("課題がありません", "");
  } else {
    out.push("| 日 | 課題 | 点数 |", "|---|---|---|");
    for (const s of p.scores) {
      out.push(`| ${scoreDayLabel(s.day)} | ${escapeCell(s.title)} | ${escapeCell(progressLabel(s))} |`);
    }
    out.push("");
  }

  return out.join("\n");
}
