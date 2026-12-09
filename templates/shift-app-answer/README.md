# シフト管理アプリ: メンター用の答え

**メンター（Yuki）用です。学習者には見せません。** codeship は教材なので、学習者には完成品を渡しません。
学習者に渡すのは、部品（`lib/`・`config.js`）とほぼ空の画面（`content/project-templates/shift/`）と、
作り方の道すじ（`content/project-templates/shift/guide.yaml`）です。

このフォルダは、道すじの6つのステップを全部やると、たとえばこうなる、という動く完成版です。使いどころ:
- 学習者がつまずいたときに、メンターが考え方を確かめる（コードをそのまま見せない）。
- 学習者の画面がまだ途中でも、Supabase の準備（`docs/shift-supabase-setup.md`）が正しいかを確かめる。
- ヒント相談の AI が出すヒントの、答え合わせ。

## 中身

| ファイル | 中身 |
| --- | --- |
| `index.html`・`style.css`・`app.js` | 画面。お試しモード → ログイン → 合言葉 → シフトの一覧と追加 → ログアウト |
| `config.js` | Supabase の URL と anon key（空のまま。空ならお試しモード） |
| `lib/*.js` | `templates/shift-privacy/` の写し（同じ中身であることを `tests/unit/project/templates.test.ts` で確かめる） |

気をつけたところ（学習者がつまずきやすいところ）:
- codeship のプレビューでは `<form>` の送信が止められるので、`<button>` と `click` を使う。
- 処理の途中はボタンを押せなくする（合言葉を決めるボタンの2回押しで、職場が2つできないように）。
- 自分の職場は、作った順でいちばん古いものを選ぶ（毎回同じ職場がひらくように）。
- 名前は `textContent` で入れる。合言葉と鍵は変数に持つだけで、保存しない。

## 確かめ方

```
npx playwright test tests/browser/project-template.spec.ts --trace off
```

codeship のプレビューと同じ組み立て（srcdoc）・sandbox の iframe・公開ページの形（幅 390px）の3つで、お試しモードの流れを確かめます。
手で開くときは `npx serve templates/shift-app-answer` などの静的サーバーで開きます（`file://` ではモジュールが読めません）。
