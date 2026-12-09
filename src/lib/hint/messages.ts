import { HINT_DAILY_LIMIT, HINT_QUESTION_MAX } from "@/config/limits";

// ヒント相談で画面に出す文（サーバーと画面の両方から使う）

/** 相談の欄の上にいつも出す（質問とプロジェクトのファイルを毎回 AI に送るため） */
export const HINT_AI_NOTICE =
  "質問と、プロジェクトのファイルの中身が、外部の AI サービス（Groq）に送られます。同僚の実名やパスワードは書かないでください";
export const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
export const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
export const NO_PROJECT = "先にプロジェクトを作ってください";
export const EMPTY_QUESTION = "質問を書いてください";
export const QUESTION_TOO_LONG = `質問は${HINT_QUESTION_MAX}文字までです`;
export const DAILY_LIMIT = `今日の相談は${HINT_DAILY_LIMIT}回までです。明日またどうぞ`;
export const CONVERSATION_NOT_FOUND = "その相談が見つかりません";
export const AI_UNAVAILABLE = "いまは AI に相談できません。少し待ってからもう一度どうぞ";
/** 前の相談を読みこんだとき、返事の無い質問の下に出す（弾いた応答・失敗の文は保存した会話に出てこない） */
export const NO_REPLY = "この質問には、ヒントを出せませんでした";
export const CODE_ONLY = "ヒントにできませんでした。聞き方を変えてみてください";
export const AI_TIMEOUT = "AI の返事に時間がかかりすぎました。少し待ってからもう一度どうぞ";
export const SEND_FAILED = "相談を送れませんでした。時間をおいてもう一度お試しください";
export const LOAD_FAILED = "相談を読み込めませんでした。時間をおいてもう一度お試しください";
export const BAD_REQUEST = "相談の形が正しくありません。ページを読みこみ直してください";
