# codeship

プログラミング未経験者が、約2ヶ月（基礎期 約3週間 + 開発期 約5週間。1日30〜60分）で自分の Web アプリを完成させるための、招待制の学習支援アプリ。

- 基礎期: HTML/CSS/JavaScript の課題をブラウザ上で解き、採点基準に沿った採点と解説を受ける
- 開発期（R2 以降）: 企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返りを、AI のレビューを受けながら進める
- メンター: 学習者を招待し、進捗と採点結果を確認する（進捗画面は R2 以降）

いまのリリース（R1）では、機械的に判定できる基準だけをプログラムで採点する。AI による採点・レビューは R2 以降で、**Groq の無料枠**を使う（有料の API は使わない）。

技術構成: Next.js（App Router）+ Supabase（RLS）+ Vercel。運用費は0円（すべて無料枠）。

設計ドキュメント:
- 仕様: [docs/superpowers/specs/2026-12-03-codeship-design.md](docs/superpowers/specs/2026-12-03-codeship-design.md)
- R1 の実装計画: [docs/superpowers/plans/2026-12-03-codeship-r1.md](docs/superpowers/plans/2026-12-03-codeship-r1.md)

解説（レッスン）は `content/lessons/` に Markdown で置く。

## 本番の準備

Supabase・Vercel の準備、メンターのアカウント作成、学習者の招待、本番での通し確認、ログインできなくなった学習者への対応（パスワード再設定リンク）の手順は [docs/setup.md](docs/setup.md) を参照してください。

## 間違い方の保存庫

学習者がしがちな間違いの提出例を `content/mistakes/<課題id>.yaml` に置いています（課題ごとに1ファイル）。各エントリには、違反する基準の id（`hits`）と学習者向けの `explain` を付けます。

- `npm run mistakes:verify`: 全エントリを実際にブラウザで実行して採点し、`hits` とプログラム採点の結果が一致するか確認します。
- `npm run mistakes:stats`: 課題ごとの件数・型の数・`correct` の数を表示します（足りない行は「手薄」）。`--strict` を付けると、保存庫のある課題が手薄なとき終了コード1になります。

CI では `test:browser` の一部としてこの検証も走ります。
