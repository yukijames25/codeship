---
id: ext-05-filter
title: 条件に合うものだけを残す（filter）
day: 13
order: 0
summary: filter に「残すかどうか」を答える関数を渡して、配列から条件に合うものだけを集めた、新しい配列を作る書き方を知ります
track: extra
---
9日目に `if` で条件を、10日目に配列を学びました。配列の中から「条件に合うものだけ」を取り出したいときは、for 文の中に `if` を書いて、合うものを別の配列に `push` しました。同じことを短く書けるのが `filter`（フィルター、ふるい）です。「この配列のうち、この関数が `true` と答えたものだけを残してください」と頼みます。

## filter に「残す条件」の関数を渡す

配列の後ろに `.filter( )` と書き、`( )` の中に関数を入れます。関数は、1件を受け取って、**残すなら `true`、残さないなら `false`** を `return` します。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "吾輩は猫である", pages: 400 },
  { title: "走れメロス", pages: 30 },
  { title: "こころ", pages: 300 },
];
let longBooks = books.filter(function (book) {
  return book.pages >= 300;
});
console.log(longBooks);
```

`book.pages >= 300` は、300以上なら `true`、そうでなければ `false` になる式です。その答えを `return` で filter に返しています。filter は、渡した関数を1件ずつ呼び、`true` が返ってきた本だけを集めます。

## filter は、新しい配列を返す

filter の答えは、残ったものだけが入った**新しい配列**です。`let longBooks = …` のように、箱に入れて使います。元の `books` は、何も変わりません。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "吾輩は猫である", pages: 400 },
  { title: "こころ", pages: 300 },
];
let longBooks = books.filter(function (book) {
  return book.pages >= 300;
});
console.log(books.length);
console.log(longBooks.length);
```

元は3冊のまま、残ったのは2冊です。新しい配列なので、`length` で数えたり、for 文で回したりできます。`books.filter(…);` と書いただけで箱に入れないと、答えは捨てられてしまいます。

## 残ったものを1件ずつ出す

残った配列は、ふつうの配列と同じように回せます。

```try-js
let books = [
  { title: "坊っちゃん", pages: 250 },
  { title: "吾輩は猫である", pages: 400 },
  { title: "こころ", pages: 300 },
];
let longBooks = books.filter(function (book) {
  return book.pages >= 300;
});
for (let i = 0; i < longBooks.length; i++) {
  console.log(longBooks[i].title);
}
console.log("長い本は" + longBooks.length + "冊");
```

for 文で回すのは `books` ではなく `longBooks` です。`books` を回すと、全部の本が出てしまいます。

## return を忘れると、何も残らない

渡す関数で `return` を書き忘れると、関数は `undefined` を返します。filter は `undefined` を「残さない」と受け取るので、1件も残りません。

```try-js
let books = [
  { title: "吾輩は猫である", pages: 400 },
  { title: "こころ", pages: 300 },
];
let longBooks = books.filter(function (book) {
  book.pages >= 300;
});
console.log(longBooks.length);
```

エラーは出ずに、`0` が出ます。何も残らないときは、まず `return` があるかを見ましょう。

## 「以上」と「より大きい」

`>=` は「以上」で、ちょうど300も入ります。`>` は「より大きい」で、ちょうど300は入りません。上の例の `>=` を `>` にかえると、300ページの「こころ」が消えます。ちょうどの数を入れるかどうかは、filter でまちがえやすいところです。

## 参考: アロー関数で渡す

ほかの人のコードでは、`books.filter((book) => book.pages >= 300)` のように、`=>` で短く書いていることもよくあります。`{ }` を付けずに1つの式だけを書くと、その式の答えが `return` されます。`{ }` を付けたときは、`return` が要ります。

## やってみよう

1. 「filter に『残す条件』の関数を渡す」の例で、`300` を `100` にかえて、何冊残るかを見ましょう。
2. 「return を忘れると、何も残らない」の例に `return` を足して、`2` が出ることを確かめましょう。
3. 「残ったものを1件ずつ出す」の例で、for 文の `longBooks` を `books` にかえて、何が出るかを見ましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
