/**
 * 二段階認証の画面の言葉（設計書「画面の言葉」）。やさしい日本語で、画面と action はここだけを使う。
 */
export const MFA_MESSAGES = {
  setupTitle: "二段階認証を登録します",
  setupLead:
    "スマホの認証アプリ（Google Authenticator など）で、この QR コードを読みとってください。読めないときは、下の文字を入力してください。",
  codeLabel: "アプリに出ている6けたの数字",
  setupButton: "登録する",
  verifyTitle: "確認コードを入れてください",
  verifyLead: "認証アプリに出ている6けたの数字を入れてください。",
  verifyButton: "確かめる",
  factorLabel: "どの認証アプリで入れますか",
  wrongCode: "数字がちがうか、時間がすぎました。アプリの新しい数字を入れてください。",
  notSixDigits: "6けたの数字を入れてください。",
  backupHint: "スマホをなくしたときのために、別の端末にも登録しておくと安心です。",
  lastFactor: "最後の1つは消せません。先に新しい端末を登録してください。",
  enrollFailed: "登録をはじめられませんでした。時間をおいて、ページを読みなおしてください。",
  setupRestart: "登録の情報が見つかりません。ページを読みなおして、もう一度はじめてください。",
  tryLater: "うまく確かめられませんでした。時間をおいてもう一度お試しください。",
  retry: "もう一度はじめる",
  loading: "準備しています…",
} as const;
