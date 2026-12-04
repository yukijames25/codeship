/** 1日あたりの提出上限 */
export const DAILY_SUBMISSION_LIMIT = 50;
/** HTML / CSS / JS 各ファイルの最大文字数 */
export const MAX_FILE_CHARS = 50_000;
/** 考察の最大文字数 */
export const MAX_REFLECTION_CHARS = 5_000;
/** 学習者コードの実行時間の上限（ミリ秒） */
export const RUN_TIMEOUT_MS = 3_000;
/** ループガードの反復回数の上限 */
export const LOOP_MAX_ITERATIONS = 100_000;
/** ループガードの経過時間の上限（ミリ秒） */
export const LOOP_MAX_MS = 2_000;
/** 実行のときに数えるセレクタの数の上限（RunResult.dom.selectorCounts） */
export const MAX_DOM_SELECTORS = 32;
/** 実行のときに調べる CSS の（セレクタ, プロパティ）の数の上限（RunResult.dom.cssDecls） */
export const MAX_DOM_CSS_DECLS = 64;
/** RunResult.dom のセレクタの最大文字数 */
export const MAX_DOM_SELECTOR_CHARS = 200;
/** RunResult.dom のプロパティ名の最大文字数 */
export const MAX_DOM_PROPERTY_CHARS = 64;
/** RunResult.dom の CSS の値の最大文字数（超えた分は切り捨てる） */
export const MAX_DOM_VALUE_CHARS = 200;
/** iframe の中の localStorage の代わり: キーと値の文字数の合計の上限 */
export const SANDBOX_STORAGE_MAX_CHARS = 100_000;
/** iframe の中の localStorage の代わり: キーの数の上限 */
export const SANDBOX_STORAGE_MAX_KEYS = 200;
/** 最初の結果を送ったあと、増えた console 出力をまとめて親に送るまでの待ち時間（ミリ秒） */
export const RUN_LOG_FLUSH_MS = 100;
