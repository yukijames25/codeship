---
id: day18-async
title: 待つ処理と、ファイルを分ける書き方
day: 18
order: 0
summary: 時間のかかる処理を await と async で待ち、try・catch・finally で失敗に備え、待つあいだボタンを押せなくする書き方と、import と export でファイルを分けるしくみを学びます
---
開発期に作るアプリでは、保存のように**終わるまで少し時間がかかる処理**を使います。今日は、それを待つ書き方と、うまくいかなかったときの書き方を学びます。最後に、ファイルを分けて使うしくみも読みます。

## あとで終わる処理は、待たずに進む

サーバーに保存する、合言葉から鍵を作る。こういう処理は、一瞬では終わりません。ここでは、時間のかかる処理のかわりに、`wait(ms)` という関数を使います。`ms` はミリ秒で、`1000` で1秒です。`wait` の中身は、読まなくてかまいません。「時間のかかる関数」と思ってください。

```try-js
function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

console.log("1. 待ち始めます");
wait(1000);
console.log("2. 1秒たちました？");
```

2行とも、すぐに出ます。`wait` や保存のような「あとで終わる」関数は、JavaScript が終わるのを**待たずに**、次の行へ進むからです。（6日目の `for` のような、ふつうの処理は、終わってから次の行へ進みます。）

## await と async

**`await`**（アウェイト、「待つ」）を前に付けると、その処理が終わるまで、次の行へ進みません。`await` を中で使う関数には、`function` の前に **`async`**（エイシンク）を付けます。付け忘れると、エラーになります。

```try-js
function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

async function main() {
  console.log("1. 待ち始めます");
  await wait(1000);
  console.log("2. 1秒たちました");
}
main();
```

今度は、2行目が1秒あとに出ます。

## try・catch・finally

時間のかかる処理は、失敗することもあります。断られたり、通信が切れたりします。失敗すると、関数は**エラーを投げます**（`throw`）。何もしないと、そこで止まってしまいます。

失敗に備えるときは、**`try`**（試す）・**`catch`**（受け止める）・**`finally`**（最後に）を使います。

```try-js
function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

async function send(text) {
  await wait(500);
  if (text === "") {
    throw new Error("空の文字は送れません");
  }
}

async function main() {
  try {
    await send("");
    console.log("送りました");
  } catch (error) {
    console.log("失敗: " + error.message);
  } finally {
    console.log("おしまい");
  }
}
main();
```

`try` の中でエラーが起きると、残りの行（`送りました`）は動かずに、`catch` へ飛びます。`catch (error)` の `error` は、受け止めたエラーに付ける名前です（`e` など、自分で決めてかまいません）。`error.message` で、エラーのわけが読めます。`finally` の中は、うまくいっても、エラーでも、**かならず**動きます。

## 待つあいだはボタンを押せなくする

待っているあいだにボタンをもう一度押されると、同じ処理が2回動きます。そこで、押したらすぐ、ボタンの **`disabled`**（ディセーブルド、「使えない」）を `true` にします。終わったら `false` に戻します。戻す行は `finally` に書きます。`try` の中に書くと、エラーのときに動かず、ボタンが押せないままになるからです。

```try
--- html
<button type="button" id="send">送る</button>
<p id="note"></p>
--- js
function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

let button = document.getElementById("send");
let note = document.getElementById("note");

button.addEventListener("click", async function () {
  button.disabled = true;
  note.textContent = "送っています…";
  try {
    await wait(1000);
    note.textContent = "送りました";
  } finally {
    button.disabled = false;
  }
});
```

押すと、1秒のあいだボタンが薄くなり、押せなくなります。押したときの関数にも、`async` を付けています。

## ファイルを分ける: import と export

アプリが大きくなると、JavaScript を何個かのファイルに分けます。ほかのファイルで使ってほしい関数には **`export`**（エクスポート、「外に出す」）を付けます。使う側は **`import`**（インポート、「取り込む」）で取り込みます。

```js
// greet.js
export function greet(name) {
  return "こんにちは、" + name;
}
```

```js
// app.js
import { greet } from "./greet.js";
console.log(greet("Aさん"));
```

`import` を使うファイルは、HTML で `<script type="module" src="app.js"></script>` のように、`type="module"`（モジュール、部品）を付けて読み込みます。

基礎期の画面は1ファイルなので、ここでは読むだけです。開発期では、ほかのファイルにある部品の関数を、この `import` の書き方で取り込んで使います。

## やってみよう

1. 「await と async」の例で、`await` を消して動かし、順番がどう変わるか見ましょう。
2. 「try・catch・finally」の例で、`send("")` を `send("こんにちは")` に変えて、出力がどう変わるか見ましょう。
3. 「送る」ボタンを、すばやく2回押しましょう。2回目は押せないはずです。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
