"use client";

import { useId, useState } from "react";
import { ENTRY_FILE } from "@/lib/project/files";

/**
 * ファイルの一覧。押すとエディタで開く。開いているファイルは名前を変えたり消したりできる（index.html はできない）。
 * 名前を確かめるのは filesReducer。ここは入力を渡すだけ。
 */
export function FileList({
  paths,
  active,
  error,
  onSelect,
  onAdd,
  onRename,
  onRemove,
  onClearError,
}: {
  paths: string[];
  active: string;
  error: string | null;
  onSelect: (path: string) => void;
  /** 足せたら true（入力欄を空にする） */
  onAdd: (path: string) => boolean;
  /** 変えられたら true */
  onRename: (from: string, to: string) => boolean;
  onRemove: (path: string) => void;
  /** 名前を書き直したとき、前の名前のエラーを消す */
  onClearError: () => void;
}) {
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const addId = useId();
  const renameId = useId();
  const errorId = useId();

  function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    if (onAdd(newName)) setNewName("");
  }

  function submitRename(e: React.FormEvent) {
    e.preventDefault();
    if (renaming && onRename(renaming, renameTo)) setRenaming(null);
  }

  return (
    <section aria-labelledby="files-heading" className="min-w-0 space-y-3">
      <h2 id="files-heading" className="text-lg font-bold">
        ファイル
      </h2>
      {/* スマホの幅では横に並べ、広い画面では縦の一覧にする */}
      <ul className="flex flex-wrap gap-2 lg:block lg:divide-y lg:divide-line lg:rounded lg:border lg:border-line lg:bg-surface-raised">
        {paths.map((p) => (
          <li key={p} className="max-w-full">
            <button
              type="button"
              onClick={() => onSelect(p)}
              aria-current={p === active ? "true" : undefined}
              className={`flex min-h-11 max-w-full items-center rounded border px-3 text-left font-mono text-sm break-all lg:w-full lg:rounded-none lg:border-0 ${
                p === active
                  ? "border-accent bg-surface-line font-bold"
                  : "border-line-strong bg-surface-raised hover:bg-surface-line"
              }`}
            >
              {p === active && (
                <span aria-hidden="true" className="mr-1 text-accent">
                  ▶
                </span>
              )}
              {p}
            </button>
          </li>
        ))}
      </ul>

      <details className="group rounded border border-line" open={error !== null || renaming !== null || undefined}>
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-bold">
          <span aria-hidden="true" className="mr-2 inline-block text-xs text-accent transition-transform group-open:rotate-90">▶</span>
          ファイルを足す・名前を変える・消す
        </summary>
        <div className="space-y-4 border-t border-line px-3 py-3">
          {active !== ENTRY_FILE && renaming !== active && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setRenaming(active);
                  setRenameTo(active);
                }}
                className="btn btn-secondary btn-sm min-h-11"
              >
                名前を変える
              </button>
              <button
                type="button"
                onClick={() => onRemove(active)}
                className="btn btn-secondary btn-sm min-h-11 text-ng"
              >
                このファイルを消す
              </button>
            </div>
          )}
          {active === ENTRY_FILE && (
            <p className="meta text-xs">index.html は入口のファイルなので、名前を変えたり消したりできません。</p>
          )}
    
          {renaming === active && (
            <form onSubmit={submitRename} className="space-y-2">
              <label htmlFor={renameId} className="block text-sm font-bold">
                「{renaming}」の新しい名前
              </label>
              <input
                id={renameId}
                value={renameTo}
                onChange={(e) => {
                  setRenameTo(e.target.value);
                  if (error) onClearError();
                }}
                aria-describedby={error ? errorId : undefined}
                autoComplete="off"
                spellCheck={false}
                className="field min-h-11 w-full font-mono text-sm"
              />
              <div className="flex gap-2">
                <button type="submit" className="btn btn-secondary btn-sm min-h-11">
                  変える
                </button>
                <button type="button" onClick={() => {
                    setRenaming(null);
                    if (error) onClearError();
                  }}
                  className="btn btn-secondary btn-sm min-h-11">
                  やめる
                </button>
              </div>
            </form>
          )}
    
          <form onSubmit={submitAdd} className="space-y-2">
            <label htmlFor={addId} className="block text-sm font-bold">
              ファイルを足す
            </label>
            <div className="flex gap-2">
              <input
                id={addId}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (error) onClearError();
                }}
                placeholder="例: script.js"
                aria-describedby={`${addId}-help${error ? ` ${errorId}` : ""}`}
                autoComplete="off"
                spellCheck={false}
                className="field min-h-11 min-w-0 flex-1 font-mono text-sm"
              />
              <button type="submit" className="btn btn-secondary btn-sm min-h-11 shrink-0">
                足す
              </button>
            </div>
            <p id={`${addId}-help`} className="meta text-xs">
              .html / .css / .js のファイルを足せます。フォルダに入れるときは lib/crypto.js のように書きます。
            </p>
          </form>
        </div>
      </details>

      <p id={errorId} role="alert" className="text-sm text-ng">
        {error}
      </p>
    </section>
  );
}
