---
id: day15-review
title: 基礎期のふりかえりと開発期へ
day: 15
order: 2
summary: 3週間の基礎期をふりかえり、入力・一覧・保存のデータの流れを図で整理して、ミニ制作3と開発期の準備をします
---
15日間、おつかれさまでした。このページでは、基礎期の3週間をふりかえります。そのあと、データの流れを1枚の図にして、次の課題「ミニ制作3: 出費メモ」の準備をします。ミニ制作は、時間がかかったら、翌日にずれてもかまいません。

## 3週間でできるようになったこと

| 週 | 学んだこと | 道具 |
|---|---|---|
| 1週目 | 見出し・段落・リスト・リンク、色と余白、変数、`console.log`、繰り返し | HTML・CSS・JS の3つのタブ |
| 2週目 | 入力欄と表、flex で並べる、if、配列 | `input`・`table`・`display: flex`・`if`・`for` |
| 3週目 | オブジェクト、関数、ページを書きかえる、ボタンで動かす、保存する | `{ }`・`function`・`getElementById`・`addEventListener`・`localStorage` |

3週間前は、`console.log` で1行出すことも初めてでした。いまは、入力欄とボタンのあるページを自分で作り、データを保存できます。

## データの流れ

ミニ制作3で作る出費メモは、データが3つの道を行き来します。読書ノートでたとえると、**本棚（配列）、見える棚（画面）、しまっておく箱（保存）**です。

```
入力欄 --押す--> 配列 expenses --render()--> 画面（一覧と合計）
                    |  ^
        setItem     |  |   getItem と parse
      stringify     v  |   （ページを開いたとき）
                  localStorage
```

道は3本です。

1. **配列 → 画面**: `render` 関数が、配列の全部を `li` にして、一覧と合計を作り直します（13・14日目）。
2. **配列 → 保存**: `JSON.stringify` で文字にして、`setItem` で保存します（15日目）。
3. **保存 → 配列**: ページを開いたとき、`getItem` で読み、`null` でなければ `JSON.parse` で配列に戻します。そのあと `render()` で画面に出します。

「全部消す」ボタンは、**画面と保存の両方**を空にします。画面だけ消すと、次に開いたとき、保存から戻ってきてしまいます。

## 3つのタブの役割

| タブ | 受け持つところ | ミニ制作3で書くもの |
|---|---|---|
| HTML | ページの中身 | 入力欄、ボタン、一覧と合計を入れる場所 |
| CSS | 見た目 | 色、余白、並べ方（自由） |
| JS | 動き | 追加、作り直し、保存、読み込み、全部消す |

ミニ制作3は、最初から3つのタブが空です。台本が使う `id` は、`item`・`price`・`add`・`list`・`total`・`clear` と、決まっています。

## 小さな見本を動かす

次の例は、本の冊数を数えて保存する小さなページです。3つのタブの役割と、データの流れを見てみましょう。

```try
--- html
<h2>読書カウンター</h2>
<button type="button" id="plus">1冊読んだ</button>
<button type="button" id="reset">0に戻す</button>
<p id="count">0冊</p>
--- css
button {
  padding: 4px 12px;
}
#count {
  font-size: 20px;
  color: green;
}
--- js
let count = 0;

function render() {
  document.getElementById("count").textContent = count + "冊";
}

let saved = localStorage.getItem("count");
if (saved !== null) {
  count = Number(saved);
}
render();

document.getElementById("plus").addEventListener("click", function () {
  count = count + 1;
  localStorage.setItem("count", count);
  render();
});

document.getElementById("reset").addEventListener("click", function () {
  count = 0;
  localStorage.removeItem("count");
  render();
});
```

「1冊読んだ」を押して、もう一度「動かしてみる」を押しても、冊数は残ります。「0に戻す」は、`count` と保存の**両方**を戻しています。

## 開発期へ

16日目からは、いまの自分の力で、自分のアプリを作る期間（開発期）に入ります。企画で使う言葉を、いまのうちにそろえておきましょう。

- **入力**: 使う人が打ち込むもの（品名、金額、読んだ本の名前）
- **一覧**: たまったデータを並べて見せるもの
- **保存**: 次に開いたときも残すこと

ミニ制作3のあと、自分のアプリでは「何を入力して、何を一覧にして、何を保存したいか」を考えます。出費メモは、その小さな見本です。

## やってみよう

1. 例の JS で、`render();` の行を、保存を読む `if` の前に動かして、冊数がどう出るか見ましょう。見たら元に戻します。
2. 例に「1冊読んだ」を3回押してから、「0に戻す」の `localStorage.removeItem("count");` の行を消して動かし、「0に戻す」のあとに「動かしてみる」を押すと、冊数がどうなるか見ましょう。見たら元に戻します。
3. 自分が作りたいアプリで、「入力」「一覧」「保存」にあたるものを、1つずつ書き出してみましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。

このあと16・17日目で、アプリがどこで動くかを読みます。
