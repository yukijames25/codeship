---
id: ext-07-category
title: 種類ごとに合計する（totals[key]）
day: 13
order: 0
summary: オブジェクトの名前を [ ] で決めて、種類ごとの合計を、1つのオブジェクトに足し上げていく書き方を知ります
track: extra
---
読んだページ数を、小説・図鑑のような種類ごとに合計したい、ということがあります。種類ごとに箱（変数）を1つずつ作ると、種類が増えるたびにコードを書きかえることになります。そこで、**1つのオブジェクト**に「種類の名前: 合計」を入れていきます。

## [ ] で名前を決めて読む

11日目に、オブジェクトの中身は `book.title` のように `.` で取り出しました。`book["title"]` のように、`[ ]` の中に名前を文字で書いても、同じものが取り出せます。

```try-js
let book = { title: "こころ", pages: 400 };
console.log(book.title);
console.log(book["title"]);
let key = "pages";
console.log(book[key]);
```

`[ ]` の中には、変数も書けます。`book[key]` は、`key` に入っている名前（ここでは `"pages"`）の中身を取り出します。名前を、あとから変数で決められるのが `[ ]` のよいところです。

## [ ] で名前を決めて入れる

`[ ]` を使えば、空のオブジェクト `{}` に、新しい名前を足していけます。

```try-js
let sums = {};
sums["小説"] = 120;
sums["図鑑"] = 30;
console.log(sums);
```

## はじめての名前は undefined

まだ入れていない名前を読むと、`undefined`（まだ決まっていない）が出ます。`undefined` に数を足すと、`NaN`（数ではない）になります。

```try-js
let sums = {};
console.log(sums["小説"]);
sums["小説"] = sums["小説"] + 120;
console.log(sums["小説"]);
```

いちど `NaN` になると、あとからいくら足しても `NaN` のままです。だから、はじめての名前のときは、まず `0` を入れてから足します。

```try-js
let sums = {};
if (sums["小説"] === undefined) {
  sums["小説"] = 0;
}
sums["小説"] = sums["小説"] + 120;
console.log(sums["小説"]);
```

## 種類ごとに足し上げる

読書の記録を for 文で1件ずつ見て、その本の種類 `genre` を名前にして、ページ数を足していきます。

```try-js
let logs = [
  { title: "こころ", pages: 120, genre: "小説" },
  { title: "昆虫図鑑", pages: 30, genre: "図鑑" },
  { title: "坊っちゃん", pages: 80, genre: "小説" },
  { title: "魚図鑑", pages: 20, genre: "図鑑" },
];
let sums = {};
for (let i = 0; i < logs.length; i++) {
  let genre = logs[i].genre;
  if (sums[genre] === undefined) {
    sums[genre] = 0;
  }
  sums[genre] = sums[genre] + logs[i].pages;
}
console.log(sums);
```

コードの中に `"小説"` や `"図鑑"` と書いていないのに、種類ごとの合計ができました。新しい種類の本が増えても、コードを書きかえずに、名前が1つ増えるだけです。

ここで `sums.genre` と書くのはやめましょう。`.` のあとは名前そのものなので、`"genre"` という名前の中身になってしまいます。変数に入っている名前を使うときは、`sums[genre]` と `[ ]` で書きます。

## 名前を1つずつ取り出す（for...in）

オブジェクトの名前を1つずつ取り出して回すときは、`for (let 名前 in オブジェクト)` と書きます。名前は、入れた順に出てきます。

```try-js
let sums = { 小説: 200, 図鑑: 50 };
for (let genre in sums) {
  console.log(genre + "は" + sums[genre] + "ページ");
}
```

`in` のかわりに `of` と書くと、「くり返せない」というエラーになります。配列は `of`、オブジェクトの名前は `in` です。

## 参考: ほかの書き方

- `sums[genre] = (sums[genre] || 0) + logs[i].pages;` と書くと、`undefined` のときだけ `0` を使って足せます。
- `Object.keys(sums)` は、名前を並べた配列を作ります。for 文や forEach で回すこともできます。

## やってみよう

1. 「種類ごとに足し上げる」の例で、`if` の3行を消すと、何が出るかを見ましょう。
2. 同じ例の `logs` に、`{ title: "星の図鑑", pages: 40, genre: "宇宙" },` を足して、名前が1つ増えることを見ましょう。
3. 「名前を1つずつ取り出す」の例で、`sums[genre]` を `sums.genre` にかえると、何が出るかを見ましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
