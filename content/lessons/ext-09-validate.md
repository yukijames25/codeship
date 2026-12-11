---
id: ext-09-validate
title: 入力をチェックして、だめなら足さない（return）
day: 14
order: 0
summary: 入力欄が空のときや、数が 0 以下のときに、エラーの文を出して、return で関数をそこで終わらせる書き方を知ります
track: extra
---
14日目は、ボタンを押して、入力欄の文字を一覧に足しました。でも、何も入れずに「追加」を押しても、空の行が足されてしまいます。ページ数に `0` や `-5` を入れても、そのまま足されます。今回は、**入力をチェックして、だめなときはエラーの文を出し、足さない**書き方を学びます。

## return で、そこで終わらせる

12日目に、`return` は「答えを返す」ものでした。12日目に少し出てきた、もう1つの働きもあります。**関数の手順を、そこで終わらせる**ことです。返すものが無いときは、`return;` とだけ書きます。

```try-js
function check(pages) {
  if (pages <= 0) {
    console.log("ページ数は1以上にしてください");
    return;
  }
  console.log(pages + "ページを足します");
}

check(120);
check(0);
```

`check(0)` では、`if` の中の `return;` で関数が終わるので、「足します」の行は動きません。家を出る前に忘れ物に気づいたら、そこで引き返すのと同じです。

## 空の文字と比べる

入力欄に何も入れていないとき、`.value` は空の文字 `""` です。`=== ""` で比べると、空かどうかが分かります。

```try-js
let title = "";
console.log(title === "");
title = "こころ";
console.log(title === "");
```

## 0 以下を止める

数の欄が空のとき、`Number("")` は `0` になります。だから、`<= 0`（0 以下）で比べれば、空のときも、`0` やマイナスのときも、まとめて止められます。`< 0` だと、`0` が通ってしまいます。

```try-js
console.log(Number(""));
console.log(0 <= 0);
console.log(0 < 0);
```

## ボタンの関数でチェックする

読書ノートの「追加」に、チェックを付けた例です。エラーの文は、`<p>` に `textContent` で出します。

```try
--- html
<input type="text" id="title">
<input type="number" id="pages">
<button type="button" id="add">追加</button>
<p id="message"></p>
<ul id="shelf"></ul>
--- js
let books = [];

function render() {
  let shelf = document.getElementById("shelf");
  shelf.textContent = "";
  for (let i = 0; i < books.length; i++) {
    let li = document.createElement("li");
    li.textContent = books[i].title + "（" + books[i].pages + "ページ）";
    shelf.appendChild(li);
  }
}

document.getElementById("add").addEventListener("click", function () {
  let title = document.getElementById("title").value;
  let pages = Number(document.getElementById("pages").value);
  if (title === "") {
    document.getElementById("message").textContent = "本の名前を入れてください";
    return;
  }
  if (pages <= 0) {
    document.getElementById("message").textContent = "ページ数は1以上にしてください";
    return;
  }
  document.getElementById("message").textContent = "";
  books.push({ title: title, pages: pages });
  render();
});
```

何も入れずに押すと、エラーの文だけが出て、一覧は増えません。正しく入れて押すと、エラーの文が消えて、1行足されます。

## チェックは足す前に

チェックは、`push` より**前**に書きます。`push` のあとで調べても、もう足されています。また、`return;` を忘れると、エラーの文を出したあとも手順が続き、そのまま足されてしまいます。

## 参考: ほかの書き方

- `if (title === "" || pages <= 0)` のように、`||`（または）で2つの条件をまとめられます。ただし、エラーの文は1つになります。
- `title.trim()` は、前後の空白を取りのぞいた文字を作ります。空白だけの入力も止めたいときに使います。
- `alert` は、codeship では窓が出ません。エラーの文は、ページの中に出しましょう。

## やってみよう

1. 「ボタンの関数でチェックする」の例で、名前を空にして「追加」を押し、何が出るかを見ましょう。
2. 同じ例で、1つ目の `return;` を消して、名前を空にして押すと、一覧とエラーの文がどうなるかを見ましょう。
3. 同じ例で、`<=` を `<` にかえて、ページ数に `0` を入れて押すと、どうなるかを見ましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
