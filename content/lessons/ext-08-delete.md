---
id: ext-08-delete
title: 「消す」ボタンで1件消す（splice）
day: 14
order: 0
summary: splice で配列から1件を取り除く書き方と、一覧の行ごとに「消す」ボタンを作って、押した行だけを消す書き方を知ります
track: extra
---
14日目は、ボタンを押して一覧に1件足し、`render` で作り直しました。読書ノートを使っていると、まちがえて足した本を消したくなります。今回は、一覧の行ごとに「消す」ボタンを付けて、**押した行だけを消す**書き方を学びます。

## splice で、配列から取り除く

配列から途中の1件を取り除くときは、`splice`（スプライス）を使います。`( )` には、**何番目から**と、**何件**を、`,` で区切って入れます。番号は、10日目のとおり 0 から数えます。

```try-js
let titles = ["吾輩は猫である", "坊っちゃん", "走れメロス", "こころ"];
titles.splice(1, 1);
console.log(titles);
```

`splice(1, 1)` は「1番目から、1件を取り除く」です。`"坊っちゃん"` が消えて、後ろの本が1つずつ前につめられます。`splice` は、新しい配列を作るのではなく、**元の配列そのもの**が変わります。

## 2つ目の数を忘れると

2つ目の数（何件）を書かないと、どうなるでしょう。

```try-js
let titles = ["吾輩は猫である", "坊っちゃん", "走れメロス", "こころ"];
titles.splice(1);
console.log(titles);
```

`["吾輩は猫である"]` だけが残りました。何件かを書かないと、その番号から**最後まで全部**を取り除きます。1件だけ消したいときは、かならず `1` を書きましょう。

## 行ごとにボタンを作る

ボタンも、`li` と同じように `document.createElement("button")` で作れます。文字は `textContent` で入れ、`li` の中に `appendChild` で入れます。

```try
--- html
<ul id="shelf"></ul>
--- js
let books = ["吾輩は猫である", "坊っちゃん"];
let shelf = document.getElementById("shelf");
for (let i = 0; i < books.length; i++) {
  let li = document.createElement("li");
  li.textContent = books[i];
  let button = document.createElement("button");
  button.type = "button";
  button.textContent = "読んだ";
  li.appendChild(button);
  shelf.appendChild(li);
}
```

`li.textContent = …` は、`li` の中を**まるごと書きかえます**。だから、文字を入れたあとで、ボタンを `appendChild` します。順番を逆にすると、入れたボタンが消えてしまいます。

## ボタンごとに、押したときの動きを決める

作ったボタン1つずつに、`addEventListener("click", …)` を付けます。for 文の中で付けると、どのボタンも、**作ったときの `i`** を覚えています。

```try
--- html
<ul id="shelf"></ul>
--- js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
for (let i = 0; i < books.length; i++) {
  let li = document.createElement("li");
  li.textContent = books[i];
  let button = document.createElement("button");
  button.type = "button";
  button.textContent = "これ";
  button.addEventListener("click", function () {
    console.log(i + "番目の「" + books[i] + "」を押しました");
  });
  li.appendChild(button);
  document.getElementById("shelf").appendChild(li);
}
```

2つ目の「これ」を押すと、`1番目の「坊っちゃん」を押しました` と出ます。どのボタンを押したかが、`i` で分かります。for 文の `i` は、`let` で作りましょう。`let` なら、回るたびに別の `i` が作られるので、ボタンごとにちがう番号を覚えます。

## 消したら、作り直す

押した行を消すには、押したときの関数の中で `splice(i, 1)` をし、そのあと `render()` を呼んで、画面を作り直します。

```try
--- html
<ul id="shelf"></ul>
--- js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];

function render() {
  let shelf = document.getElementById("shelf");
  shelf.textContent = "";
  for (let i = 0; i < books.length; i++) {
    let li = document.createElement("li");
    li.textContent = books[i];
    let button = document.createElement("button");
    button.type = "button";
    button.textContent = "外す";
    button.addEventListener("click", function () {
      books.splice(i, 1);
      render();
      console.log("残り" + books.length + "冊");
    });
    li.appendChild(button);
    shelf.appendChild(li);
  }
}

render();
```

配列を変えても、画面は**自分では変わりません**。`render()` を呼ぶと、一覧を空にして、残った本だけで作り直します。作り直すときに番号も 0 から振り直されるので、次に押すボタンも、正しい行を指します。

## やってみよう

1. 「splice で、配列から取り除く」の例で、`splice(1, 1)` を `splice(0, 2)` にして、何が残るかを見ましょう。
2. 「消したら、作り直す」の例で、「坊っちゃん」の「外す」を押し、残りの冊数が出力の欄に出ることを見ましょう。
3. 同じ例で、`render();` の行を消して「外す」を押し、画面と、出力の欄の冊数を見比べましょう。見たら元に戻します。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
