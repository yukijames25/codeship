# 解説の図（計画16） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 文だけだと分かりにくい所に図を入れ、解説を読み続けやすくする（Yuki の助言「文字だけでなく画像でも解説したら飽きない」）。

**Architecture:** 図は手で書いた SVG（`public/lessons/<名前>.svg`）。解説の Markdown から `![説明](/lessons/<名前>.svg)` で出す（react-markdown の既定の img。新しい依存なし）。画像生成 AI は使わない（日本語の文字が崩れる・¥0・直しやすさ）。content:check に「解説が指す図が public にあり、説明（alt）が空でない」を足す。

**Tech Stack:** SVG、Next.js 16（public の静的ファイル）、react-markdown、Vitest、Playwright。

**Spec:** 親設計 `docs/superpowers/specs/2026-12-03-codeship-design.md`（§7 教材。やさしい日本語、初心者向け）。この計画が図の設計を兼ねる（小さな変更）。

## Approaches（決めたこと）
- A. 手書き SVG（採用）: 文字がくっきり、軽い、文を直せる、¥0。
- B. 画像生成 AI（Gemini など）: 日本語の文字が崩れやすく、Yuki の手で1枚ずつ作る必要がある。飾りの挿絵なら後で使える。
- C. Mermaid などの図の道具: 新しい依存が増え、見た目の自由がない。

## Global Constraints
- 新しい npm 依存なし。¥0。DB・src/app の画面の作りは変えない（img の見た目を整える CSS 数行と content:check の確かめは可）。
- アプリは暗い見た目に固定（globals.css の `color-scheme: only dark`）。図は暗い背景の上で読めること: SVG に自分の背景（角の丸い四角、暗い色 `#1f2430` 程度か、明るい紙色でもよいが全図でそろえる）を持たせ、文字と背景のコントラストは 4.5:1 以上。
- 文字はやさしい日本語・です/ます不要（図のラベルは短い名詞でよい）。解説の本文と同じ言葉を使う（本文にない英語・用語を図に出さない）。
- 文字の大きさ: 幅 360px のスマホで縮んでも読める（viewBox の幅 640 前後なら font-size 20 以上）。font-family は `"Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif`（img の SVG は外のフォントを読めないので system のフォント）。
- 1図 1つのこと。色だけで意味を分けない（ラベルか形も変える）。
- 図は課題の答えを見せない（課題と同じ形・同じ値のコードを図に書かない。各課題の yaml を見て確かめる）。
- `alt` は図の中身を1〜2文で言う（画面読み上げで図なしでも分かる）。図のすぐ前か後に、本文で図を指す一言（「下の図のように」など）。
- Playwright は `--trace off`、`playwright install` はしない。

## Review Focus
1. 図の言葉・コードが、その解説の本文と食い違わない（用語・値・順番）。
2. 図が課題の答えをそのまま見せていない。
3. スマホ幅（360px）と広い画面の両方で、図の文字が読め、横にはみ出さない。
4. SVG に script・外部参照・イベント属性がない（静的な絵だけ）。
5. alt が空・「図」だけ、になっていない。

---

### Task 1: 図を出す仕組みと、週1〜2・16〜17日目の図

**Files:**
- Create: `public/lessons/*.svg`、`tests/unit/content/figures.test.ts`
- Modify: `src/lib/content/lesson.ts`（content:check に図の確かめ）、`src/app/globals.css`（`.prose-ja img` を `max-width:100%; height:auto; display:block; margin` 程度）、下の解説の md

- [ ] **Step 1: テスト** `figures.test.ts`: content/lessons/*.md の `![alt](/lessons/x.svg)` をすべて拾い、(a) `public/lessons/x.svg` がある (b) alt が2文字以上で「図」だけでない (c) SVG に `<script`・`on[a-z]+=`・`href="http`・`xlink:href="http` がない (d) `viewBox` がある。lesson.ts の検査関数を使う形にして、content:check でも同じ確かめが走るようにする。FAIL を確かめる。
- [ ] **Step 2: 図を描いて入れる**（各解説を全部読んでから。言葉は本文に合わせる）:
  1. `day1-html` — タグの入れ子: html の箱の中に head と body、body の中に h1 と p（箱の中に箱）。
  2. `day4-box` — margin・border・padding・中身の4重の箱（本文の説明の順と名前）。
  3. `day6-loop` — for の1回ずつ: 「はじめ → 条件を見る → 中身 → 1増やす → 条件を見る …」の輪と、条件が「いいえ」で外へ（本文の例の値を使い、課題の値は使わない）。
  4. `day8-layout` — Flexbox: 親の箱と子の箱が横に並ぶ（display:flex なし／ありの見比べ）。本文で扱うプロパティだけ。
  5. `day9-if` — if / else の分かれ道（本文の例で）。
  6. `day16-web-app` — レストランのたとえ（お客さん＝ブラウザ、店員＝サーバー、倉庫＝DB）と、リクエスト／レスポンスの矢印。codeship の構成の図があればそれと1枚にしてよい（本文の言い方どおり）。
  7. `day17-shared-app` — 2人のスマホ → サーバー（名前で見られる人を分ける）→ DB、ブラウザで鍵をかける位置。本文の言い方どおり。
  入れる場所は本文の流れで一番効く1か所（その節の説明の直後）。
- [ ] **Step 3: 見て確かめる。** dev サーバー（`npm run dev`、要るなら .env.example を見て、DB なしで解説ページが開けるか確かめる。開けなければ、SVG を Playwright で直接開き、幅 360px と 900px の画像を撮る）で、各図を 360px と 900px で撮って自分で見て、文字の重なり・はみ出し・小さすぎを直す。画像は `/tmp/claude-0/-home-user-codeship/c2dbf8d4-8b3b-53d9-93ce-f2a27b3a5131/scratchpad/figures/` に置く（コミットしない）。
- [ ] **Step 4: 確かめのコマンド** `npm run typecheck`、`npm run lint`、`npx vitest run`、`npm run content:check`。
- [ ] **Step 5: コミット** `content: 解説に図を入れる（週1〜2・16〜17日目）（計画16）`（2行の trailer）。

### Task 2（3週目のマージのあと）: 週3の図
- `day13-dom`（HTML と DOM の木、querySelector で1つを指す）、`day14-event`（ボタンを押す → 関数が動く → 画面が変わる）、`day15-storage`（localStorage はこのブラウザだけ・DB はどこからでも）。Task 1 と同じ決まり。
