---
id: ext-10-save-delete
title: 消したことも保存する（splice のあとに setItem）
day: 15
order: 0
summary: 配列と localStorage は別のものなので、splice で消したあとにも setItem で保存し直す書き方と、保存する順番を知ります
track: extra
---
15日目は、本を足したときに `localStorage` に保存して、ページを開き直しても残るようにしました。発展課題の「消す」ボタンでは、`splice` で1件を取り除きました。この2つを合わせると、ひとつ困ったことが起きます。**消した本が、読み込み直すと戻ってくる**のです。今回は、消したことも保存する書き方を学びます。

## 配列とメモ帳は、別のもの

`expenses` や `books` のような配列は、ページの中の変数です。`localStorage` は、ブラウザの小さなメモ帳です。`setItem` は、そのときの配列を文字にして、メモ帳に**写しておく**だけです。あとで配列を変えても、メモ帳の中身は、写したときのままです。

```try-js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
localStorage.setItem("toRead", JSON.stringify(books));

books.splice(1, 1);
console.log("配列: " + books.length + "冊");
console.log("メモ帳: " + JSON.parse(localStorage.getItem("toRead")).length + "冊");
```

配列は2冊に減りましたが、メモ帳は3冊のままです。ページを開き直すと、メモ帳の3冊が読み戻されるので、消したはずの「坊っちゃん」が戻ってきます。

## 変えたら、そのたびに保存する

メモ帳を配列と同じにしておくには、配列を**変えるたびに**、`setItem` で写し直します。足したときだけでなく、消したときもです。

```try
--- html
<ul id="shelf"></ul>
--- js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
let saved = localStorage.getItem("toRead");
if (saved !== null) {
  books = JSON.parse(saved);
}

function render() {
  let shelf = document.getElementById("shelf");
  shelf.textContent = "";
  for (let i = 0; i < books.length; i++) {
    let li = document.createElement("li");
    li.textContent = books[i];
    let button = document.createElement("button");
    button.type = "button";
    button.textContent = "読んだ";
    button.addEventListener("click", function () {
      books.splice(i, 1);
      localStorage.setItem("toRead", JSON.stringify(books));
      render();
    });
    li.appendChild(button);
    shelf.appendChild(li);
  }
}

render();
```

「坊っちゃん」の「読んだ」を押してから、もう一度「動かしてみる」を押しても、「坊っちゃん」は戻ってきません。押したときの関数の中で、取り除く・保存する・作り直す、の3つを順に行っています。

## 保存する順番

`setItem` は、**呼んだそのとき**の配列を写します。だから、取り除くより前に保存すると、取り除く前の配列が写されてしまいます。

```try-js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
localStorage.setItem("order", JSON.stringify(books));
books.splice(0, 1);
console.log(localStorage.getItem("order"));
```

出力には、3冊とも出ます。`splice` と `setItem` の行を入れかえて動かすと、2冊になります。「取り除いてから、保存する」の順にしましょう。`render()` は、保存の前でも後でもかまいません。

## filter で、残すものを選ぶ

取り除くのではなく、**残すものだけを選んで**、新しい配列にする書き方もあります。13日目の発展課題の `filter` です。`filter` に渡す関数の2つ目には、何番目かが入ります。

```try-js
let books = ["吾輩は猫である", "坊っちゃん", "走れメロス"];
let pushed = 1;
books = books.filter(function (book, index) {
  return index !== pushed;
});
console.log(books);
```

`filter` は元の配列を変えないので、`books = …` と入れ直すのを忘れないようにします。入れ直したあとに、同じように `setItem` で保存します。

## 保存を1つの関数にまとめる

保存する場所が2か所、3か所と増えると、どこかで書き忘れがちです。保存の1行を `save` のような関数にまとめておき、配列を変えたあとに `save();` と呼ぶと、読みやすくなります。名前は、何をするかが分かるものにしましょう。

## やってみよう

1. 「変えたら、そのたびに保存する」の例で、「読んだ」を押してから、もう一度「動かしてみる」を押し、消えたままになることを見ましょう。
2. 同じ例で、まず1行目の上に `localStorage.removeItem("toRead");` を足して1回「動かしてみる」を押し、1. で保存した中身を消します。足した行を消し、押したときの関数の中の `localStorage.setItem(…)` の行も消してから、1. をやり直しましょう。本が戻ってくることを見たら、元に戻します。
3. 「保存する順番」の例で、`splice` と `setItem` の行を入れかえて、出力がどう変わるかを見ましょう。

保存した中身を消して最初に戻したくなったら、`localStorage.removeItem("toRead")` を1回だけ動かします。うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
