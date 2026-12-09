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
/** 台本（run_steps）の手の数の上限 */
export const RUN_STEPS_MAX = 20;
/** 台本の reload の回数の上限 */
export const RUN_STEPS_MAX_RELOADS = 3;
/** 台本の fill の value の最大文字数 */
export const RUN_STEP_VALUE_MAX_CHARS = 200;
/** 台本の wait の1手で待つ時間の上限（ミリ秒） */
export const RUN_STEP_WAIT_MAX_MS = 2_000;
/** 台本の wait の合計の上限（ミリ秒）。全体の時間の上限の半分にして、残りを操作と読み込みに残す */
export const RUN_STEPS_WAIT_TOTAL_MAX_MS = 5_000;
/** 台本のある実行の全体の時間の上限（ミリ秒） */
export const RUN_STEPS_TIMEOUT_MS = 10_000;
/** 各手のあとに待つ時間（ミリ秒） */
export const RUN_STEP_SETTLE_MS = 50;
/** 最後の手のあとに待つ時間（ミリ秒） */
export const RUN_STEPS_FINAL_WAIT_MS = 300;
/** プロジェクトの1ファイルの最大文字数 */
export const PROJECT_FILE_MAX_CHARS = 100_000;
/** プロジェクトのファイルの数の上限 */
export const PROJECT_MAX_FILES = 30;
/** プロジェクトの全ファイルの合計の最大文字数 */
export const PROJECT_TOTAL_MAX_CHARS = 500_000;
/** プロジェクトの版の保存（版の保存・戻す・公開）の、1日（日本時間）の回数の上限 */
export const PROJECT_DAILY_SAVE_LIMIT = 200;
/** プロジェクトの版のひとことの最大文字数（DB の check と同じ） */
export const PROJECT_NOTE_MAX_CHARS = 200;
/** 目標の終了日を延ばす理由の最大文字数 */
export const TARGET_DATE_REASON_MAX = 200;
/** AI ヒント相談の質問の最大文字数（画面・/api/hint・ask.ts で止め、prompt.ts で AI に渡すときも同じ長さで切る） */
export const HINT_QUESTION_MAX = 1_000;
/** AI ヒント相談の、1日（日本時間）の質問の回数の上限（作り直しは数えない） */
export const HINT_DAILY_LIMIT = 30;
