---
id: day15-storage
title: ブラウザに保存する（localStorage）
day: 15
order: 0
summary: ブラウザの小さなメモ帳 localStorage に setItem と getItem で入れて出し、JSON.stringify と JSON.parse で配列を保存し、最初の null を扱う書き方を学びます
---
14日目までの読書ノートは、「実行」を押し直すと、足した本が消えていました。変数に入れたものは、ページを開き直すと、なくなるからです。今日は、**ページを開き直しても残るように保存する**書き方を学びます。

## localStorage: ブラウザの小さなメモ帳

ブラウザには、`localStorage`（ローカルストレージ）という小さなメモ帳があります。「名前（キー）」を付けて文字を書いておくと、あとで同じ名前で読み出せます。ふせんに「今月の目標」と書いて、冷蔵庫に貼っておくようなものです。

本物のサイトでは、ブラウザを閉じて次の日に開いても、メモ帳の中身は残っています。codeship でも、「実行」を押し直したときや「動かしてみる」を押し直したときに、中身が残ります。ただし、codeship の中では、書き方に決まりがあります（下の「codeship で使う書き方」）。

## setItem と getItem で入れて出す

入れるのは `setItem("名前", "文字")`、出すのは `getItem("名前")` です。`localStorage` は、`L` だけ大文字です。

```try-js
localStorage.setItem("goal", "今月は3冊読む");
let goal = localStorage.getItem("goal");
console.log(goal);
```

出力の欄に `今月は3冊読む` と出ます。もう一度「動かしてみる」を押しても、メモ帳の中身は残っています。消したいときは、`localStorage.removeItem("goal")` です。

このメモ帳は、そのブラウザの中だけにあります。下の図のように、別の端末のブラウザで同じ名前を読んでも、`null`（何もない）です。どこからでも見られる DB は、16日目で読みます。

![このブラウザの localStorage に "goal" の名前で入れた「今月は3冊読む」は、このブラウザの getItem では出ますが、別の端末のブラウザでは null（何もない）になる図。下の DB（サーバー側の、データをしまう場所）には、どちらの端末からも届きます。](/lessons/day15-storage.svg)

数も入れられますが、読み出すと**文字**になります。14日目の `.value` と同じです。数として使うなら、`Number(…)` で戻します。

```try-js
let count = Number(localStorage.getItem("count"));
count = count + 1;
localStorage.setItem("count", count);
console.log("読んだ冊数: " + count);
```

押すたびに、1、2、3と増えます。

## 最初は null

さっきの例では、1回目の `getItem("count")` に、まだ何も保存されていませんでした。何も保存されていない名前を読むと、`getItem` は**`null`**（何もない、という意味の値）を返します。`Number(null)` は `0` になるので、この例はうまく動きました。

文字や配列を戻すときは、`null` のままだと困ります。そこで、`null` でないときだけ使います。

```try-js
let saved = localStorage.getItem("memo");
if (saved !== null) {
  console.log("前回のメモ: " + saved);
} else {
  console.log("まだメモがありません");
}
localStorage.setItem("memo", "星の王子さまを読み始めた");
```

1回目は「まだメモがありません」、2回目からは「前回のメモ」が出ます。

## 文字しか入らない: JSON.stringify と JSON.parse

`localStorage` に入るのは、**文字だけ**です。配列をそのまま入れると、どうなるでしょう。

```try-js
let titles = ["吾輩は猫である", "坊っちゃん"];
localStorage.setItem("titles", titles);
console.log(localStorage.getItem("titles"));
```

`吾輩は猫である,坊っちゃん` のように、ただの文字になります。配列が入っているのではなく、文字として読める形に直されただけです。これでは、配列に戻せません。さらに、オブジェクトを入れると `[object Object]` という意味のない文字になってしまいます。

配列やオブジェクトを保存するときは、**`JSON.stringify(…)`** で、きちんと戻せる文字に変えます。読み出したあとは、**`JSON.parse(…)`** で、もとの配列に戻します。

```try-js
let titles = ["吾輩は猫である", "坊っちゃん"];
let text = JSON.stringify(titles);
console.log(text);
localStorage.setItem("shelf", text);

let back = JSON.parse(localStorage.getItem("shelf"));
console.log(back.length + "冊");
console.log(back[1]);
```

`text` は `["吾輩は猫である","坊っちゃん"]` という文字です。`JSON.parse` で戻した `back` は、本物の配列なので、`length` も `[1]` も使えます。

「保存するときは `stringify`、読むときは `parse`」と、セットで覚えましょう。

## 実行し直しても残る、データを消す

課題の画面で「実行」を押し直しても、保存した中身は残ります。最初の状態に戻したいときは、実行結果の下の「保存したデータを消す」ボタンを押します。保存した中身があるときだけ、ボタンが出ます。

## codeship で使う書き方

codeship の画面では、保存は、かならず `setItem`・`getItem`・`removeItem` の3つで書きます。この画面で保存に使えるのは、この3つだけと考えてください。

ネットでは、`localStorage.goal = "…"` や `localStorage["goal"]` のような書き方も見かけます。本物のブラウザでは動きますが、codeship の画面では、この書き方で入れたものは保存されず、「実行」し直すと消えます。`setItem` で入れたものを、`localStorage["goal"]` で読み出すこともできません。`sessionStorage` という似たものもありますが、こちらも codeship では残りません。ここでは使いません。

## やってみよう

1. 「冊数」の例を3回「動かしてみる」で押して、数が増えることを見ましょう。
2. 「配列」の例で、`JSON.stringify(titles)` を `titles` に変えて、1行目の出力を見ましょう。見たら元に戻します。
3. 「前回のメモ」の例で、`!== null` の行を `=== null` に変えると、何が起きるか予想してから動かしましょう。見たら元に戻します。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
