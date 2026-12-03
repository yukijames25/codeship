import { DAILY_SUBMISSION_LIMIT } from "@/config/limits";

/** 提出 API が返すメッセージ（画面にそのまま出す） */
export const BAD_REQUEST_MESSAGE = "提出内容が大きすぎるか、形が正しくありません";
export const NOT_FOUND_MESSAGE = "課題が見つかりません";
export const LIMIT_MESSAGE = `今日の提出回数の上限（${DAILY_SUBMISSION_LIMIT}回）に達しました。明日また提出してください`;
export const UNAUTHORIZED_MESSAGE = "ログインしてください";
export const SERVER_ERROR_MESSAGE = "提出を保存できませんでした。もう一度試してください";
export const UNSUPPORTED_MEDIA_TYPE_MESSAGE = "提出内容の形が正しくありません";
export const FORBIDDEN_MESSAGE = "不正なリクエストです";
