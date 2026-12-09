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
      <ul className="panel divide-y divide-line">
        {paths.map((p) => (
          <li key={p}>
            <button
              type="button"
              onClick={() => onSelect(p)}
              aria-current={p === active ? "true" : undefined}
              className={`flex min-h-11 w-full items-center px-3 text-left font-mono text-sm break-all ${
                p === active ? "bg-surface-line font-bold" : "hover:bg-surface-line"
              }`}
            >
              {p === active && <span aria-hidden="true" className="mr-1 text-accent">▶</span>}
              {p}
            </button>
          </li>
        ))}
      </ul>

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
          <button type="button" onClick={() => onRemove(active)} className="btn btn-secondary btn-sm min-h-11 text-ng">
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
            onChange={(e) => setRenameTo(e.target.value)}
            aria-describedby={error ? errorId : undefined}
            autoComplete="off"
            spellCheck={false}
            className="field min-h-11 w-full font-mono text-sm"
          />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-secondary btn-sm min-h-11">
              変える
            </button>
            <button type="button" onClick={() => setRenaming(null)} className="btn btn-secondary btn-sm min-h-11">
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
            onChange={(e) => setNewName(e.target.value)}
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

      <p id={errorId} role="alert" className="text-sm text-ng">
        {error}
      </p>
    </section>
  );
}
