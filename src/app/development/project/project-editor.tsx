"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  publishProject,
  refreshProjectLib,
  restoreProjectVersion,
  saveProjectDraft,
  saveProjectVersion,
  unpublishProject,
} from "@/app/development/project/actions";
import { PROJECT_NOTE_MAX_CHARS } from "@/config/limits";
import { timeInTokyo } from "@/lib/dates";
import { registerPendingSaves } from "@/lib/pending-saves";
import type { ProjectFiles } from "@/lib/project/files";
import type { ProjectGuide } from "@/lib/project/templates";
import { FileList } from "./file-list";
import { filesReducer, initialFilesState, languageOf, sortedPaths, type FilesAction, type FilesState } from "./files-reducer";
import { GuidePanel, type RelatedTitles } from "./guide-panel";
import { HintPanel, type HintActions } from "./hint-panel";
import { PreviewPane } from "./preview-pane";
import { createProjectSync, type ProjectSync, type SyncStatus } from "./project-sync";
import { PublishPanelView, type Busy, type Message } from "./publish-panel";
import { VersionListView, versionDate, type VersionItem } from "./version-list";

// CodeMirror はブラウザだけで動かす
const CodeEditor = dynamic(() => import("@/app/_components/code-editor"), {
  ssr: false,
  loading: () => <div className="meta flex h-96 items-center justify-center">エディタを読み込んでいます…</div>,
});

/** 入力が止まってから書きかけを保存するまで */
const SAVE_DELAY_MS = 1000;
/** 書きかけの保存に失敗したとき、自動で1回だけ送り直すまで */
const SAVE_RETRY_MS = 5000;

/** 画面が使うサーバーの処理（page.tsx から Server Actions を渡す。テストでは代わりのものを渡す） */
export interface ProjectActions extends HintActions {
  saveProjectDraft: typeof saveProjectDraft;
  saveProjectVersion: typeof saveProjectVersion;
  restoreProjectVersion: typeof restoreProjectVersion;
  publishProject: typeof publishProject;
  unpublishProject: typeof unpublishProject;
  refreshProjectLib: typeof refreshProjectLib;
}

export type MobileTab = "editor" | "preview" | "guide" | "hint";

/** スマホで「相談」を開いていないあいだに返事が届いたときの、切りかえの印の読み上げ */
export const HINT_UNREAD_LABEL = "返事が届きました";

/** スマホの幅の、表示する欄の切りかえボタン。unread なら点と「返事が届きました」を付ける */
export function MobileTabButton({
  label,
  pressed,
  unread = false,
  onClick,
}: {
  label: string;
  pressed: boolean;
  unread?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`relative min-h-11 flex-1 rounded border px-2 text-sm font-bold ${
        pressed
          ? "border-accent bg-accent text-on-accent"
          : "border-line-strong bg-surface-raised text-fg-muted hover:bg-surface-line hover:text-fg"
      }`}
    >
      {label}
      {unread && (
        <>
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 inline-block size-2.5 rounded-full bg-accent ring-2 ring-surface-raised"
          />
          <span className="sr-only">（{HINT_UNREAD_LABEL}）</span>
        </>
      )}
    </button>
  );
}

export function removeConfirmText(path: string): string {
  return `「${path}」を消します。中身も消えます（前に保存した版には残ります）。\n消しますか？`;
}

export function restoreConfirmText(createdAt: string): string {
  return `${versionDate(createdAt)}の版に戻します。\nいま画面にある内容は、その版の中身に置きかわります（いまの内容を残したいときは、先に「保存（版にする）」を押してください）。\n戻しますか？`;
}

export const UNPUBLISH_CONFIRM_TEXT =
  "公開をやめます。いまの URL を開いても、見られなくなります（もう一度公開すると、新しい URL になります）。\nやめますか？";

export const LIB_REFRESH_HELP =
  "lib/ の中だけを、新しい部品に入れかえます。app.js・index.html・style.css・config.js は変わりません";
export const LIB_REFRESHED_TEXT = "部品を新しくしました（版にも残しました）";
const LIB_ALREADY_NEW_TEXT = "部品は、もう新しくなっています";

/**
 * 「部品を新しくする」を行う。画面の今の中身（未保存の編集をふくむ）を送る。
 * done ならボタンを隠す。files があれば、画面の中身をそれに入れかえる（版に戻すと同じ）。
 */
export async function runLibRefresh(
  sync: Pick<ProjectSync, "runOp" | "change">,
  refresh: ProjectActions["refreshProjectLib"],
  current: () => ProjectFiles,
): Promise<{ done: boolean; files: ProjectFiles | null; message: Message }> {
  const r = await sync.runOp((files, baseUpdatedAt) => refresh(files, baseUpdatedAt));
  if (!r.ok) return { done: false, files: null, message: { text: r.message, tone: "error" } };
  if (r.versionId === null) {
    // サーバーは何も書いていないが、同期は送った中身を保存済みとみなすので、画面の中身をもう一度渡す
    sync.change(current());
    return { done: true, files: null, message: { text: LIB_ALREADY_NEW_TEXT, tone: "info" } };
  }
  return { done: true, files: r.files, message: { text: LIB_REFRESHED_TEXT, tone: "info" } };
}

/** 保存の欄の「部品を新しくする」ボタンと説明 */
export function LibRefreshView({
  busy,
  conflict,
  onRefresh,
}: {
  busy: Busy;
  conflict: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="meta text-sm">{LIB_REFRESH_HELP}</p>
      <button
        type="button"
        onClick={onRefresh}
        disabled={busy !== null || conflict}
        className="btn btn-secondary min-h-11 px-4"
      >
        {busy === "lib" ? "入れかえています…" : "部品を新しくする"}
      </button>
    </div>
  );
}

export function ProjectEditor({
  userId,
  initialFiles,
  initialUpdatedAt,
  versions,
  publishedVersionId,
  publishedUrl,
  guide,
  relatedTitles,
  actions,
  libOutdated = false,
  initialMobileTab = "editor",
  confirm = (text: string) => window.confirm(text),
}: {
  userId: string;
  initialFiles: ProjectFiles;
  /** 読みこんだときの書きかけの updated_at（自動保存の基準） */
  initialUpdatedAt: string;
  versions: VersionItem[];
  publishedVersionId: string | null;
  publishedUrl: string | null;
  /** 作り方の道すじ。無ければ出さない */
  guide: ProjectGuide | null;
  /** 道すじに出てくる課題・解説の題名 */
  relatedTitles: RelatedTitles;
  actions: ProjectActions;
  /** lib/ がシフト管理のひな形より古い（「部品を新しくする」ボタンを出す） */
  libOutdated?: boolean;
  /** スマホの幅で最初に見せる欄（画面の確認用） */
  initialMobileTab?: MobileTab;
  confirm?: (text: string) => boolean;
}) {
  const [filesState, setFilesState] = useState<FilesState>(() => initialFilesState(initialFiles));
  const stateRef = useRef(filesState);
  const [status, setStatus] = useState<SyncStatus>({ kind: "idle" });
  const [sync] = useState(() =>
    createProjectSync({
      files: initialFiles,
      updatedAt: initialUpdatedAt,
      saveDraft: actions.saveProjectDraft,
      delayMs: SAVE_DELAY_MS,
      retryMs: SAVE_RETRY_MS,
      onStatus: setStatus,
    }),
  );
  const conflict = status.kind === "conflict";
  const [busy, setBusy] = useState<Busy>(null);
  const [saveMessage, setSaveMessage] = useState<Message>(null);
  const [publishMessage, setPublishMessage] = useState<Message>(null);
  const [url, setUrl] = useState<string | null>(publishedUrl);
  const [publishedId, setPublishedId] = useState<string | null>(publishedVersionId);
  const [note, setNote] = useState("");
  const [showLibRefresh, setShowLibRefresh] = useState(libOutdated);
  const [tab, setTab] = useState<MobileTab>(guide || initialMobileTab !== "guide" ? initialMobileTab : "editor");
  const skipUnloadPrompt = useRef(false);
  const noteId = useId();
  /** スマホで「相談」を開いていないあいだに、返事かお知らせが届いた */
  const [hintUnread, setHintUnread] = useState(false);
  const [unreadAnnounce, setUnreadAnnounce] = useState("");
  const hintBoxRef = useRef<HTMLDivElement>(null);

  function selectTab(key: MobileTab) {
    setTab(key);
    if (key === "hint") {
      setHintUnread(false);
      setUnreadAnnounce("");
    }
  }

  /** 返事が届いたとき、相談の欄が見えていなければ（スマホで別の欄を開いている）印をつけて知らせる */
  const onHintArrive = useCallback(() => {
    const box = hintBoxRef.current;
    if (!box || box.getClientRects().length > 0) return;
    setHintUnread(true);
    setUnreadAnnounce(`相談に${HINT_UNREAD_LABEL}`);
  }, []);

  /** filesReducer を通して状態を変え、中身が変わったら自動保存に渡す */
  const apply = useCallback(
    (action: FilesAction): FilesState => {
      const prev = stateRef.current;
      const next = filesReducer(prev, action);
      if (next === prev) return next;
      stateRef.current = next;
      setFilesState(next);
      if (next.files !== prev.files && action.type !== "replace") sync.change(next.files);
      return next;
    },
    [sync],
  );

  // 画面を離れるとき（アンマウント）に、未保存の中身を送る
  useEffect(() => () => sync.flush(), [sync]);
  // ログアウトボタンなどが、離れる前に保存を待てるようにする
  useEffect(() => registerPendingSaves({ hasUnsaved: sync.hasUnsaved, settle: sync.settle }), [sync]);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (skipUnloadPrompt.current || !sync.hasUnsaved()) return;
      sync.flush();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [sync]);

  const onEdit = useCallback(
    (value: string) => apply({ type: "edit", path: stateRef.current.active, content: value }),
    [apply],
  );

  async function saveVersion(e: React.FormEvent) {
    e.preventDefault();
    if (busy || conflict) return;
    setBusy("version");
    setSaveMessage(null);
    const r = await sync.runOp((files, baseUpdatedAt) => actions.saveProjectVersion(files, note, baseUpdatedAt));
    setBusy(null);
    if (r.ok) {
      setNote("");
      setSaveMessage({ text: "版を保存しました。下の「保存した版」に追加されました", tone: "info" });
    } else {
      setSaveMessage({ text: r.message, tone: "error" });
    }
  }

  async function publish() {
    if (busy || conflict) return;
    setBusy("publish");
    setPublishMessage(null);
    const r = await sync.runOp((files, baseUpdatedAt) => actions.publishProject(files, baseUpdatedAt));
    setBusy(null);
    if (r.ok) {
      setUrl(r.url);
      setPublishedId(r.versionId);
      setPublishMessage({ text: "公開しました", tone: "info" });
    } else {
      setPublishMessage({ text: r.message, tone: "error" });
    }
  }

  async function unpublish() {
    if (busy || !confirm(UNPUBLISH_CONFIRM_TEXT)) return;
    setBusy("unpublish");
    setPublishMessage(null);
    let r: Awaited<ReturnType<ProjectActions["unpublishProject"]>>;
    try {
      r = await actions.unpublishProject();
    } catch {
      r = { ok: false, message: "公開をやめられませんでした。時間をおいてもう一度お試しください" };
    }
    setBusy(null);
    if (r.ok) {
      setUrl(null);
      setPublishedId(null);
      setPublishMessage({ text: "公開をやめました", tone: "info" });
    } else {
      setPublishMessage({ text: r.message, tone: "error" });
    }
  }

  async function restore(v: VersionItem) {
    if (busy || conflict || !confirm(restoreConfirmText(v.created_at))) return;
    setBusy("restore");
    setSaveMessage(null);
    const r = await sync.runOp((_files, baseUpdatedAt) => actions.restoreProjectVersion(v.id, baseUpdatedAt));
    setBusy(null);
    if (r.ok) {
      apply({ type: "replace", files: r.files });
      setSaveMessage({ text: `${versionDate(v.created_at)}の版に戻しました`, tone: "info" });
    } else {
      setSaveMessage({ text: r.message, tone: "error" });
    }
  }

  async function refreshLib() {
    if (busy || conflict) return;
    setBusy("lib");
    setSaveMessage(null);
    const r = await runLibRefresh(sync, actions.refreshProjectLib, () => stateRef.current.files);
    setBusy(null);
    if (r.files) apply({ type: "replace", files: r.files });
    if (r.done) setShowLibRefresh(false);
    setSaveMessage(r.message);
  }

  function removeFile(path: string) {
    if (!confirm(removeConfirmText(path))) return;
    apply({ type: "remove", path });
  }

  function reloadPage() {
    skipUnloadPrompt.current = true;
    window.location.reload();
  }

  const getFiles = useCallback(() => stateRef.current.files, []);
  const getOpenPath = useCallback(() => stateRef.current.active, []);
  const paths = sortedPaths(filesState.files);
  const active = filesState.active;
  const tabs: { key: MobileTab; label: string }[] = [
    { key: "editor", label: "エディタ" },
    { key: "preview", label: "プレビュー" },
    ...(guide ? [{ key: "guide" as const, label: "道すじ" }] : []),
    { key: "hint", label: "相談" },
  ];
  const shownOnMobile = (key: MobileTab) => (tab === key ? "" : "hidden lg:block");

  return (
    <div className="space-y-8">
      {conflict && <ConflictNotice onReload={reloadPage} />}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 保存 */}
        <section aria-labelledby="save-heading" className="panel min-w-0 space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id="save-heading" className="font-bold">
              保存
            </h2>
            <p aria-live="polite" className="text-sm">
              <SyncStatusText status={status} />
            </p>
          </div>
          <p id={`${noteId}-help`} className="meta text-sm">
            書きかけは自動で保存されます。区切りのよいところで「保存（版にする）」を押すと、今の内容が「版」として残り、あとで戻せます。
          </p>
          <form onSubmit={saveVersion} className="space-y-2">
            <label htmlFor={noteId} className="block text-sm font-bold">
              ひとこと（なくてもかまいません）
            </label>
            <div className="flex gap-2">
              <input
                id={noteId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={PROJECT_NOTE_MAX_CHARS}
                placeholder="例: 一覧が出た"
                aria-describedby={`${noteId}-help`}
                className="field min-h-11 min-w-0 flex-1"
              />
              <button type="submit" disabled={busy !== null || conflict} className="btn btn-primary min-h-11 shrink-0 px-4">
                {busy === "version" ? "保存しています…" : "保存（版にする）"}
              </button>
            </div>
          </form>
          {showLibRefresh && <LibRefreshView busy={busy} conflict={conflict} onRefresh={refreshLib} />}
          <p role="status" aria-live="polite" className={`text-sm ${saveMessage?.tone === "error" ? "text-ng" : ""}`}>
            {saveMessage?.text}
          </p>
        </section>

        <PublishPanelView
          url={url}
          busy={busy}
          conflict={conflict}
          message={publishMessage}
          onPublish={publish}
          onUnpublish={unpublish}
        />
      </div>

      <div className="space-y-4">
        {/* スマホの幅では、エディタ・プレビュー・道すじ・相談を切りかえて見る */}
        <div role="group" aria-label="表示する欄" className="flex gap-1 lg:hidden">
          {tabs.map((t) => (
            <MobileTabButton
              key={t.key}
              label={t.label}
              pressed={tab === t.key}
              unread={t.key === "hint" && hintUnread && tab !== "hint"}
              onClick={() => selectTab(t.key)}
            />
          ))}
        </div>
        {/* 相談の欄が隠れていると、その中の読み上げは届かないので、ここで知らせる */}
        <p aria-live="polite" className="sr-only">
          {unreadAnnounce}
        </p>

        {guide && (
          <section aria-labelledby="guide-heading" className={shownOnMobile("guide")}>
            <details open className="group/guide panel px-4 py-2">
              <summary className="flex min-h-11 cursor-pointer items-baseline py-2">
                <span
                  aria-hidden="true"
                  className="mr-2 inline-block text-sm text-accent transition-transform group-open/guide:rotate-90"
                >
                  ▶
                </span>
                <h2 id="guide-heading" className="flex flex-wrap items-baseline gap-x-2 text-lg font-bold">
                  {guide.title}
                  <span className="meta text-sm font-normal whitespace-nowrap">{guide.steps.length} ステップ</span>
                </h2>
              </summary>
              <div className="mt-1 mb-2">
                <GuidePanel guide={guide} relatedTitles={relatedTitles} />
              </div>
            </details>
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)]">
          <div className={`min-w-0 ${shownOnMobile("editor")}`}>
            <FileList
              paths={paths}
              active={active}
              error={filesState.error}
              onSelect={(path) => apply({ type: "select", path })}
              onAdd={(path) => apply({ type: "add", path }).error === null}
              onRename={(from, to) => apply({ type: "rename", from, to }).error === null}
              onRemove={removeFile}
              onClearError={() => apply({ type: "clearError" })}
            />
          </div>

          <section aria-labelledby="editor-heading" className={`min-w-0 space-y-3 ${shownOnMobile("editor")}`}>
            <h2 id="editor-heading" className="flex min-h-11 items-center text-lg font-bold">
              <span className="mr-2">コード:</span>
              <span className="font-mono break-all">{active}</span>
            </h2>
            <div className="overflow-hidden rounded border border-line-strong bg-surface">
              <CodeEditor
                key={active}
                language={languageOf(active)}
                label={`${active} のコード`}
                value={filesState.files[active] ?? ""}
                onChange={onEdit}
              />
            </div>
          </section>

          {/* PC ではプレビューの下に相談を出す。スマホではどちらかだけ */}
          <div className={`min-w-0 space-y-6 ${tab === "preview" || tab === "hint" ? "" : "hidden lg:block"}`}>
            <div className={shownOnMobile("preview")}>
              <PreviewPane userId={userId} getFiles={getFiles} />
            </div>
            <div ref={hintBoxRef} className={shownOnMobile("hint")}>
              <HintPanel
                userId={userId}
                actions={actions}
                flush={sync.settle}
                getOpenPath={getOpenPath}
                onArrive={onHintArrive}
              />
            </div>
          </div>
        </div>
      </div>

      <VersionListView
        versions={versions}
        publishedVersionId={publishedId}
        disabled={busy !== null || conflict}
        onRestore={restore}
      />
    </div>
  );
}

function SyncStatusText({ status }: { status: SyncStatus }) {
  switch (status.kind) {
    case "idle":
      return <span className="text-fg-muted">自動保存: オン</span>;
    case "saving":
      return <span className="text-fg-muted">保存しています…</span>;
    case "saved":
      return <span className="text-fg-muted">保存しました（{timeInTokyo(status.at)}）</span>;
    case "error":
      return (
        <span className="text-ng">
          保存できませんでした（書いた内容はこの画面に残っています。少しあとで自動でもう一度送ります）
          <span className="block">{status.message}</span>
        </span>
      );
    case "conflict":
      return <span className="text-ng">自動保存を止めました（別の画面で変わりました）</span>;
  }
}

/** 別の画面（タブ）で書きかけが変わったときのお知らせ */
function ConflictNotice({ onReload }: { onReload: () => void }) {
  return (
    <div role="alert" className="rounded border-2 border-ng-strong bg-ng-soft px-4 py-3 text-fg">
      <p className="font-bold text-ng">別の画面（タブ）で、このプロジェクトが変わりました</p>
      <p className="mt-1 text-sm">
        新しい内容を消さないように、この画面の自動保存を止めました。この画面で書いた内容のうち残したい部分があれば、コピーしてから「ページを読みこみ直す」を押してください。
      </p>
      <button type="button" onClick={onReload} className="btn btn-danger mt-3 min-h-11">
        ページを読みこみ直す
      </button>
    </div>
  );
}
