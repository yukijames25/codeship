---
id: day13-dom
title: ページを JavaScript で書きかえる（DOM）
day: 13
order: 0
summary: getElementById と textContent で文字を変え、createElement と appendChild で部品を足す、データから画面を作る書き方を学びます
---
12日目までは、答えを出力の欄に `console.log` で出してきました。でも、読書ノートを使う人が見るのは、出力の欄ではなく、**実行結果のページ**です。今日は、JavaScript で**ページの文字を書きかえたり、部品を足したりする**書き方を学びます。

## ページは JS から触れる

ブラウザは、HTML を読むと、ページの部品を木のような形に整理してもっています。見出しの下に段落、リストの下に項目、というふうに、枝分かれしています。この「ページの部品の木」を **DOM**（ドム）といいます。JavaScript から DOM を触ると、ページを書きかえられます。

## getElementById で部品を見つける

触りたい部品には、HTML で `id`（背番号）を付けておきます。JS では、`document.getElementById("名前")` で、その部品を取り出せます。`document` は、ページ全体のことです。`id` の名前には、`#` を付けません。

## textContent で文字を変える

取り出した部品の `.textContent` に文字を入れると、部品の中の文字が変わります。

```try-html
<h1 id="title">読書ノート</h1>
<p id="note">まだ読んでいません</p>
```

```try-js
let note = document.getElementById("note");
note.textContent = "吾輩は猫である を読み終わりました";
console.log(note.textContent);
```

HTML には「まだ読んでいません」と書いてありますが、JS が動くと、ページの文字が変わります。`textContent` の `C` は大文字です。`textcontent` と書くと、何も起きません。

## createElement と appendChild で部品を足す

新しい部品は、`document.createElement("li")` で作ります。作っただけでは、ページに出ません。`appendChild` で、入れたい部品の中に入れて、はじめて出ます。

```try-html
<h2>読みたい本</h2>
<ol id="wish"></ol>
```

```try-js
let wish = document.getElementById("wish");
let item = document.createElement("li");
item.textContent = "星の王子さま";
wish.appendChild(item);
```

「作る」「文字を入れる」「入れる」の3つが、1セットです。`appendChild` を忘れると、何も出ません。

## データから画面を作る

11日目の配列と for 文を組み合わせると、データの数だけ部品を作れます。部品を作る手順は、ループの**中**に書きます。外に書くと、1つしか作られません。

```try-html
<h2>本棚</h2>
<div id="shelf"></div>
```

```try-js
let books = [
  { title: "吾輩は猫である", pages: 400 },
  { title: "坊っちゃん", pages: 250 },
  { title: "走れメロス", pages: 40 },
];
let shelf = document.getElementById("shelf");
for (let i = 0; i < books.length; i++) {
  let p = document.createElement("p");
  p.textContent = books[i].title + "は" + books[i].pages + "ページ";
  shelf.appendChild(p);
}
```

`books` に1冊足して動かすと、HTML を書きかえなくても、行が増えます。画面がデータから作られているからです。

## 一度空にして作り直す

`appendChild` は、足すだけです。もう一度動かすと、前の部品が残ったまま、また増えます。作り直したいときは、先に `shelf.textContent = "";` で中身を空にします。

```try-js
let shelf = document.getElementById("shelf");
shelf.textContent = "";
let p = document.createElement("p");
p.textContent = "本棚を作り直しました";
shelf.appendChild(p);
```

ほかの人のコードで、`innerHTML` を使った書き方を見かけることがあります。やりたいことは同じようなものです。このコースでは、`textContent` で書きます。

## やってみよう

1. 「データから画面を作る」の例に、4冊目の本を足して動かし、行が1つ増えることを見ましょう。見たら元に戻します。
2. 「textContent で文字を変える」の例で、`getElementById("note")` を `getElementById("#note")` に変えて、出力の欄に出るエラーを読みましょう。見たら元に戻します。
3. 「createElement と appendChild」の例に、もう1冊足して、2冊を `wish` に入れましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
