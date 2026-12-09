import type { ProjectFiles } from "@/lib/project/files";
import { PROJECT_DRAFT_CONFLICT } from "@/lib/project/messages";

// React を使わない、書きかけの自動保存のしくみ（テストしやすいように画面から分ける）。

export type DraftSaveResult = { ok: true; updatedAt: string } | { ok: false; message: string };

/**
 * 書きかけを上書きする操作（版の保存・公開・版に戻す）の結果。files があれば、それが新しい中身（版に戻す）。
 * 失敗でも updatedAt があれば、書きかけはサーバーで書けている（それを新しい基準にする）。
 */
export type OverwriteResult =
  | { ok: true; updatedAt: string; files?: ProjectFiles }
  | { ok: false; message: string; updatedAt?: string };

export type SyncStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string }
  | { kind: "conflict"; message: string };

export interface ProjectSync {
  /** 中身が変わった。入力が止まって delayMs 後に保存する */
  change: (files: ProjectFiles) => void;
  /** 未保存の中身があれば今すぐ保存する（保存中なら、終わったあとに最新の中身で） */
  flush: () => void;
  /** 未送信を送り、送った保存と操作がすべて終わるまで待つ。全部保存できたら true */
  settle: () => Promise<boolean>;
  /**
   * 書きかけを上書きする操作を行う（op には今の中身と基準の updated_at を渡す。サーバーは基準が違えば断る）。
   * 結果待ちの自動保存があれば、その結果（新しい基準）を待ってから送る。成功したら返った updatedAt を新しい基準にする。
   * 衝突のあとは呼ばずに断る（ほかで変わった新しい中身を、古い中身で上書きしない）。
   * 操作が「別の画面で変わりました」と断られたら、衝突にする。
   */
  runOp: <R extends OverwriteResult>(
    op: (files: ProjectFiles, baseUpdatedAt: string) => Promise<R>,
  ) => Promise<R | { ok: false; message: string }>;
  latest: () => ProjectFiles;
  base: () => string;
  /** まだ保存できていない中身、または結果待ちの保存・操作があるか */
  hasUnsaved: () => boolean;
  inConflict: () => boolean;
}

const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const OP_FAILED = "通信できませんでした。時間をおいてもう一度お試しください";

function newer(a: string, b: string): string {
  return Date.parse(b) > Date.parse(a) ? b : a;
}

/**
 * 書きかけの自動保存。
 * - 入力が止まって delayMs 後に保存する。保存は1つずつ送り、保存中に入力が進んだら、終わったあと最新の中身で保存し直す。
 * - サーバーは updated_at が基準と同じときだけ書く。版の保存・公開・版に戻すも updated_at を進めるので、
 *   その結果の updatedAt を新しい基準にする。
 * - 自動保存が「別の画面で変わりました」と断られたら、結果待ちの操作が終わるのを待ってから見分ける:
 *   この画面の操作で基準が進んでいたら、新しい基準で最新の中身を送り直す（まだ保存できていない分があれば）。
 *   そうでなければ、ほかの画面で変わったので衝突にし、以後は何も送らない（読みこみ直しを案内する）。
 */
export function createProjectSync({
  files,
  updatedAt,
  saveDraft,
  delayMs,
  retryMs,
  onStatus,
}: {
  files: ProjectFiles;
  updatedAt: string;
  saveDraft: (files: ProjectFiles, baseUpdatedAt: string) => Promise<DraftSaveResult>;
  delayMs: number;
  retryMs: number;
  onStatus: (status: SyncStatus) => void;
}): ProjectSync {
  let latest = files;
  let base = updatedAt;
  /** 変更の番号。savedRev までの中身はサーバーにある */
  let rev = 0;
  let savedRev = 0;
  let conflict = false;
  let retryUsed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 送ったがまだ結果が返っていない自動保存（1つだけ） */
  let inFlight: Promise<void> | null = null;
  /** 保存中に flush されたので、終わったあとにもう一度送る */
  let again = false;
  let opsPending = 0;
  /** 自動保存の結果を待っていて、まだ送っていない操作の数 */
  let opsWaiting = 0;
  let opsIdleWaiters: (() => void)[] = [];

  const dirty = () => rev > savedRev;

  function clearTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function schedule(ms: number) {
    clearTimer();
    timer = setTimeout(flush, ms);
  }

  function opsIdle(): Promise<void> {
    if (opsPending === 0) return Promise.resolve();
    return new Promise((resolve) => opsIdleWaiters.push(resolve));
  }

  function change(next: ProjectFiles) {
    latest = next;
    rev++;
    if (conflict) return;
    retryUsed = false;
    schedule(delayMs);
  }

  function flush() {
    clearTimer();
    if (conflict || !dirty()) return;
    if (inFlight) {
      again = true;
      return;
    }
    start();
  }

  function start() {
    const sentRev = rev;
    const sentBase = base;
    const sentFiles = latest;
    let retryNow = false;
    onStatus({ kind: "saving" });
    inFlight = (async () => {
      let r: DraftSaveResult;
      try {
        r = await saveDraft(sentFiles, sentBase);
      } catch {
        r = { ok: false, message: SAVE_FAILED };
      }
      if (r.ok) {
        base = newer(base, r.updatedAt);
        savedRev = Math.max(savedRev, sentRev);
        if (!dirty()) onStatus({ kind: "saved", at: base });
        return;
      }
      if (r.message === PROJECT_DRAFT_CONFLICT) {
        // この画面の操作（版の保存・公開・版に戻す）が先に書いたのかもしれない。結果を待ってから見分ける
        await opsIdle();
        if (base !== sentBase) {
          if (dirty()) retryNow = true;
          else onStatus({ kind: "saved", at: base });
          return;
        }
        enterConflict(r.message);
        return;
      }
      onStatus({ kind: "error", message: r.message || SAVE_FAILED });
      if (!retryUsed) {
        retryUsed = true;
        schedule(retryMs);
      }
    })().finally(() => {
      inFlight = null;
      const resend = again || retryNow;
      again = false;
      if (resend && !conflict && dirty()) start();
    });
  }

  function enterConflict(message: string) {
    conflict = true;
    clearTimer();
    onStatus({ kind: "conflict", message });
  }

  async function runOp<R extends OverwriteResult>(
    op: (files: ProjectFiles, baseUpdatedAt: string) => Promise<R>,
  ): Promise<R | { ok: false; message: string }> {
    if (conflict) return { ok: false, message: PROJECT_DRAFT_CONFLICT };
    // 結果待ちの自動保存があれば、その結果（新しい基準）を待つ。待たずに今の基準で送ると、
    // サーバーでは自動保存のあとに届くので、この画面の保存なのに「別の画面で変わりました」になる。
    // 待つあいだは opsPending に数えない（その自動保存が断られたとき、まだ送っていないこの操作を待たせない）。
    // （Server Actions は1つずつ送られるので、ここで op を呼べば、あとから始まる自動保存より先に届く）
    opsWaiting++;
    try {
      while (inFlight) await inFlight;
    } finally {
      opsWaiting--;
    }
    if (conflict) return { ok: false, message: PROJECT_DRAFT_CONFLICT };
    opsPending++;
    try {
      const sentRev = rev;
      let r: R | { ok: false; message: string };
      try {
        r = await op(latest, base);
      } catch {
        r = { ok: false, message: OP_FAILED };
      }
      if (r.ok) {
        base = newer(base, r.updatedAt);
        if (r.files) {
          // 版に戻した: 画面の中身も入れかえる（それまでの入力は捨てる）
          latest = r.files;
          rev++;
          savedRev = rev;
          clearTimer();
        } else {
          savedRev = Math.max(savedRev, sentRev);
        }
        if (!dirty()) onStatus({ kind: "saved", at: base });
      } else if (r.message === PROJECT_DRAFT_CONFLICT) {
        enterConflict(r.message);
      } else if ("updatedAt" in r && typeof r.updatedAt === "string") {
        // 失敗したが、書きかけはサーバーで書けた（版に戻すなら画面と違う中身かもしれない）。
        // 新しい基準で、画面の中身を書きかけとして送り直す
        base = newer(base, r.updatedAt);
        savedRev = Math.min(savedRev, rev - 1);
        retryUsed = false;
        schedule(delayMs);
      }
      return r;
    } finally {
      opsPending--;
      if (opsPending === 0) {
        const waiters = opsIdleWaiters;
        opsIdleWaiters = [];
        waiters.forEach((w) => w());
      }
    }
  }

  async function settle(): Promise<boolean> {
    flush();
    while (inFlight || opsPending > 0 || opsWaiting > 0) {
      if (inFlight) await inFlight;
      else if (opsPending > 0) await opsIdle();
      // 自動保存の結果を待っていた操作が送られるまで、1回ゆずる
      else await Promise.resolve();
    }
    return !dirty() && !conflict;
  }

  return {
    change,
    flush,
    settle,
    runOp,
    latest: () => latest,
    base: () => base,
    hasUnsaved: () => dirty() || inFlight !== null || opsPending > 0 || opsWaiting > 0,
    inConflict: () => conflict,
  };
}
