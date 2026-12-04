---
id: day14-event
title: ボタンを押したら動かす（イベント）
day: 14
order: 0
summary: ボタンを押したときに動く addEventListener と、入力欄の .value、Number() で数にする書き方、押すたびに作り直す render 関数を学びます
---
13日目は、ページを JavaScript で書きかえました。でも、まだ「実行」を押した一瞬で終わっています。読書ノートを使う人は、ボタンを押したときに動いてほしいはずです。今日は、**ボタンを押したときに動く**書き方を学びます。

## イベント: 起きたこと

ページの上では、いろいろなことが起きます。ボタンを押す、文字を打つ、マウスを乗せる。こういう「起きたこと」を**イベント**といいます。ボタンを押したイベントの名前は `click` です。

## addEventListener で「起きたら動く」を決める

`addEventListener` は、「このイベントが起きたら、この関数を動かして」とお願いする書き方です。呼び鈴に例えると、押されるまでは何もせず、押されたときだけ鳴ります。

```try
--- html
<button type="button" id="next">次の本</button>
<p id="title">ここに本の名前が出ます</p>
--- js
let titles = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
let index = 0;

function show() {
  document.getElementById("title").textContent = titles[index];
  console.log("表示しました: " + titles[index]);
  index = index + 1;
}

document.getElementById("next").addEventListener("click", show);
```

「動かしてみる」を押しただけでは、本の名前は出ません。「次の本」を押すたびに、`show` が動いて、本の名前が変わります。押したあとの `console.log` も、出力の欄に出ます。

下の図は、「次の本」を押してから画面が変わるまでの順番です。

![「次の本」ボタンを押すと click のイベントが起き、addEventListener でお願いしておいた関数 show が動いて、画面の「ここに本の名前が出ます」が「吾輩は猫である」に変わる、という3つの順番の図。押すまでは、関数は何もしません。](/lessons/day14-event.svg)

`addEventListener("click", show)` の `show` には `()` を付けません。付けると、お願いするのではなく、その場で動かしてしまいます。「click」も、`onclick` と書くと何も起きません。

## 入力欄の値は .value で読む

入力欄に打たれた文字は、`.value` で読めます。注意は、**`.value` はいつも文字**だということです。数字を打っても、文字の `"250"` です。文字のまま足すと、つながってしまいます。

```try
--- html
<input type="number" id="pages">
<button type="button" id="check">確かめる</button>
--- js
document.getElementById("check").addEventListener("click", function () {
  let text = document.getElementById("pages").value;
  console.log(text + 10);
  console.log(Number(text) + 10);
});
```

入力欄に `250` を入れて押すと、1行目は `25010`、2行目は `260` です。`Number(…)` で、文字を数にできます。足し算や比べるときは、先に `Number` で数にしましょう。

また、`.value` を読む場所は、**ボタンを押されたときに動く関数の中**です。外で1回だけ読むと、まだ何も打たれていない空の文字を読んでしまいます。

## 押すたびに作り直す

前の日のとおり、`appendChild` は足すだけです。押すたびに足すと、同じ行が何度も出ます。そこで、画面を作る手順を関数 `render` にして、**先に空にしてから、全部を作り直します**。

```try
--- html
<ul id="shelf"></ul>
--- js
let books = ["吾輩は猫である"];

function render() {
  let shelf = document.getElementById("shelf");
  shelf.textContent = "";
  for (let i = 0; i < books.length; i++) {
    let li = document.createElement("li");
    li.textContent = books[i];
    shelf.appendChild(li);
  }
}

render();
books.push("坊っちゃん");
render();
```

2回 `render` を呼んでも、2冊分だけ出ます。ボタンの関数からも `render()` を呼べば、押すたびに最新の一覧になります。

## ネットで見かける書き方

ネットでは `<form>` と `submit` の書き方もよく見ます。でも、codeship の実行結果の中では、送信が止められていて、何も起きません。ここでは `button` と `click` を使います。同じように、`alert`（小さな窓を出す命令）も、codeship では窓が出ません。確かめたいときは、`console.log` を使いましょう。

## やってみよう

1. 「次の本」の例で、ボタンを4回押して、出力の欄に出る文字を読みましょう。3回を過ぎると、何が出るでしょう。ページの文字がどうなるかも見ましょう。`undefined` が出たら、それは「まだ決まっていない」という意味でした（10日目）。配列の外を取り出していないか、考えてみましょう。
2. 「入力欄の値」の例で、`Number(text)` を `text` に変えて、`250` を入れて押し、結果の差を見ましょう。見たら元に戻します。
3. 「押すたびに作り直す」の例で、`shelf.textContent = "";` の行を消して動かし、行がどうなるか見ましょう。見たら元に戻します。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
