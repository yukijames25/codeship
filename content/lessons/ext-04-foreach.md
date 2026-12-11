---
id: ext-04-foreach
title: 配列の1つずつに関数を動かす（forEach）
day: 12
order: 0
summary: forEach に関数を渡して、配列の1つずつに同じ手順を動かす書き方と、forEach で合計を出す書き方を知ります
track: extra
---
11日目までは、配列の全部を回すのに、番号 `i` を使う for 文を書きました。12日目には、手順に名前をつける関数を学びました。この2つを合わせた書き方が `forEach`（フォー・イーチ、1つずつ）です。「この配列の1つずつに、この関数を動かしてください」と頼みます。

## forEach に関数を渡す

配列の後ろに `.forEach( )` と書き、`( )` の中に**関数をまるごと**入れます。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "走れメロス", pages: 30 },
  { title: "吾輩は猫である", pages: 400 },
];
books.forEach(function (book) {
  console.log(book.title + "は" + book.pages + "ページ");
});
```

`function (book) { … }` には名前がありません。名前をつけずに、その場で作って渡しているからです。最後は `}` のあとに `)` と `;` が続き、`});` になります。

## 渡した関数は、1件ごとに呼ばれる

渡した関数を呼ぶのは、自分ではなく `forEach` です。配列の数だけ、前から順に呼びます。そのたびに、引数 `book` に1件ずつが入ります。中身を出して見てみましょう。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "走れメロス", pages: 30 },
];
books.forEach(function (book) {
  console.log(book);
});
```

2件なので2回呼ばれ、1回目は坊っちゃんの、2回目は走れメロスのオブジェクトが出ました。for 文の `books[i]` にあたるものが、はじめから `book` に入っています。番号 `i` も、`length` も、`i++` も書かなくてよいのです。引数の名前は自由ですが、1件を表す名前にすると読みやすくなります。

## 名前のある関数を渡す

先に `function` で作った関数を、名前で渡すこともできます。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "走れメロス", pages: 30 },
];
function show(book) {
  console.log(book.title + "を読みました");
}
books.forEach(show);
```

ここで、`show` に `( )` を**付けない**のが大事です。`books.forEach(show())` と書くと、渡す前に `show` を自分で1回呼んでしまいます。そのとき `book` には何も入っていないので、エラーで止まります。`( )` を付けて、ためしてみましょう。

## forEach で合計を出す

合計を出すときは、for 文のときと同じく、**forEach の前に** `let total = 0;` の箱を作ります。渡す関数の中で足していき、最後に forEach の**後ろ**で出します。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "走れメロス", pages: 30 },
  { title: "吾輩は猫である", pages: 400 },
];
let total = 0;
books.forEach(function (book) {
  total = total + book.pages;
});
console.log("全部で" + total + "ページ");
```

`let total = 0;` を関数の中に書くと、呼ばれるたびに0から始まり、しかも関数の外からは見えません。最後の行で「`total` が無い」というエラーになります。合計を出す行を関数の中に書くと、途中の合計が3回出ます。

## forEach は答えを返さない

`let total = books.forEach(…)` と書いても、`total` には何も入らず `undefined` になります。関数の中で `return` しても、その答えは forEach が受け取って捨ててしまいます。forEach は「1件ずつ動かす」だけの書き方です。答えは、外の箱に入れて残しましょう。

## 参考: アロー関数で渡す

ほかの人のコードでは、`books.forEach((book) => { … });` のように、`=>` で関数を渡していることもよくあります。`function (book) { … }` と同じ意味です。

## やってみよう

1. 「渡した関数は、1件ごとに呼ばれる」の例に、本を1冊足して、何回出るかを見ましょう。
2. 「名前のある関数を渡す」の例の `show` を `show()` にして、どんなエラーが出るかを見ましょう。見たら元に戻します。
3. 「forEach で合計を出す」の例で、`console.log(…)` の行を関数の中に入れて、何回、どんな数が出るかを見ましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
