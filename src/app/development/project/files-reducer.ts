import { PROJECT_MAX_FILES } from "@/config/limits";
import type { EditorLanguage } from "@/app/_components/code-editor";
import { ENTRY_FILE, isAllowedPath, type ProjectFiles } from "@/lib/project/files";

/** ファイル一覧とエディタの状態。移り変わりは filesReducer だけで行う。 */
export interface FilesState {
  files: ProjectFiles;
  /** エディタで開いているファイル */
  active: string;
  /** 直前の操作を断った理由（画面にそのまま出す） */
  error: string | null;
}

export type FilesAction =
  | { type: "select"; path: string }
  | { type: "edit"; path: string; content: string }
  | { type: "add"; path: string }
  | { type: "rename"; from: string; to: string }
  | { type: "remove"; path: string }
  /** 版に戻したときなど、中身をまるごと入れかえる */
  | { type: "replace"; files: ProjectFiles }
  | { type: "clearError" };

/** 一覧の順番: index.html が先頭、あとは名前順 */
export function sortedPaths(files: ProjectFiles): string[] {
  return Object.keys(files).sort((a, b) => {
    if (a === ENTRY_FILE) return -1;
    if (b === ENTRY_FILE) return 1;
    return a.localeCompare(b);
  });
}

/** 拡張子からエディタの言語を決める */
export function languageOf(path: string): EditorLanguage {
  if (path.endsWith(".html")) return "html";
  if (path.endsWith(".css")) return "css";
  return "js";
}

function pickActive(files: ProjectFiles, wanted: string): string {
  if (Object.hasOwn(files, wanted)) return wanted;
  if (Object.hasOwn(files, ENTRY_FILE)) return ENTRY_FILE;
  return sortedPaths(files)[0] ?? ENTRY_FILE;
}

export function initialFilesState(files: ProjectFiles): FilesState {
  return { files, active: pickActive(files, ENTRY_FILE), error: null };
}

/** 新しい名前を確かめる。使えれば null、使えなければ理由 */
function nameProblem(files: ProjectFiles, path: string): string | null {
  if (path === "") return "ファイルの名前を入れてください（例: script.js）。";
  if (!isAllowedPath(path)) {
    return `「${path}」という名前は使えません。英数字・-・_・. で、拡張子は .html / .css / .js にしてください（フォルダは1段までです。例: lib/crypto.js）。`;
  }
  if (Object.hasOwn(files, path)) return `「${path}」はもうあります。`;
  return null;
}

export function filesReducer(state: FilesState, action: FilesAction): FilesState {
  switch (action.type) {
    case "select":
      if (!Object.hasOwn(state.files, action.path)) return state;
      return { ...state, active: action.path, error: null };
    case "edit":
      if (!Object.hasOwn(state.files, action.path)) return state;
      if (state.files[action.path] === action.content) return state;
      return { ...state, files: { ...state.files, [action.path]: action.content } };
    case "add": {
      const path = action.path.trim();
      if (Object.keys(state.files).length >= PROJECT_MAX_FILES) {
        return { ...state, error: `ファイルは ${PROJECT_MAX_FILES} 個までです。` };
      }
      const problem = nameProblem(state.files, path);
      if (problem) return { ...state, error: problem };
      return { files: { ...state.files, [path]: "" }, active: path, error: null };
    }
    case "rename": {
      const to = action.to.trim();
      if (!Object.hasOwn(state.files, action.from)) return state;
      if (action.from === ENTRY_FILE) return { ...state, error: `${ENTRY_FILE} は名前を変えられません。` };
      if (to === action.from) return { ...state, error: null };
      const problem = nameProblem(state.files, to);
      if (problem) return { ...state, error: problem };
      const files: ProjectFiles = {};
      for (const [p, c] of Object.entries(state.files)) files[p === action.from ? to : p] = c;
      return { files, active: state.active === action.from ? to : state.active, error: null };
    }
    case "remove": {
      if (action.path === ENTRY_FILE) return { ...state, error: `${ENTRY_FILE} は消せません。` };
      if (!Object.hasOwn(state.files, action.path)) return state;
      const files = { ...state.files };
      delete files[action.path];
      return { files, active: pickActive(files, state.active), error: null };
    }
    case "replace":
      return { files: action.files, active: pickActive(action.files, state.active), error: null };
    case "clearError":
      return state.error === null ? state : { ...state, error: null };
  }
}
