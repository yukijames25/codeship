# codeship

プログラミング未経験者が1ヶ月で自分のWebアプリを完成させるための学習支援アプリ。

- 基礎期: HTML/CSS/JavaScriptの課題をブラウザ上で解き、AIが採点基準に沿って採点・解説する
- 開発期: 企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返りを、AIのレビューを受けながら進める
- メンター画面: 学習者の進捗とAIの採点結果を確認できる

技術構成（予定）: Next.js + Supabase + Vercel、AI採点は Claude API

設計ドキュメント: `docs/superpowers/specs/`（作成予定）

## 本番の準備

codeship は、プログラミング未経験者が HTML/CSS/JavaScript の課題をブラウザ上で解き、メンターが進捗を確認できる招待制の学習支援アプリです。

Supabase・Vercel の準備、メンターのアカウント作成、学習者の招待、本番での通し確認の手順は [docs/setup.md](docs/setup.md) を参照してください。
