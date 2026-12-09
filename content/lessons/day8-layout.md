---
id: day8-layout
title: 横に並べる・表の枠線（class・flex）
day: 8
order: 0
summary: class でタグを選ぶ書き方、flex と gap で横に並べる書き方、表の枠線の付け方を知ります
---
昨日は、入力欄と表を HTML で書きました。今日は CSS で、それを見やすく整えます。入力欄を**横一列に並べる**書き方と、表に**枠線**を付ける書き方です。

## class と .名前 のセレクタ

3日目に、セレクタ（どのタグに注文するか）は `p` や `h2` のようなタグの名前だ、と書きました。でも、タグの名前で選ぶと、同じタグ全部に注文が届きます。「この `<p>` だけ」と選びたいときは、タグに **class**（クラス）という名前を付けます。

`<p class="done">星の王子さま</p>`

CSS では、`.done` のように、class の名前の前に `.`（ドット）を付けて選びます。`.` は「class の名前で選ぶ」という印です。

7日目の `id` とくらべると、「**class は名札、id は背番号**」です。背番号は、7日目のゼッケンの番号と同じで、チームの中で1人に1つだけです。`id` も、1つのページで同じ名前を2回使えません。名札の「図書係」は、何人が付けてもかまいません。`class` も、同じ名前をいくつのタグに付けてもかまいません。この名札は、7日目の `<label>` とは別のもので、画面には出ません。CSS が選ぶための名前です。

下の例は、読み終わった本にだけ `class="done"` を付けています。

```try
--- html
<h2>今月の本</h2>
<p class="done">星の王子さま</p>
<p>走れメロス</p>
<p class="done">坊っちゃん</p>
--- css
.done {
  color: gray;
}
```

`class="done"` を付けた2冊だけ、灰色になりました。

## display: flex で横に並べる

`<div>` は、中身をまとめるための箱です。自分では見た目を変えません。`<p>` と同じく、1つで横1行をまるごと使うので、`<div>` を3つ書くと、縦に3段に積み重なります。

本棚に本を立てるように、箱を横に並べたいときは、**外側の箱**に `display: flex;` と書きます。`display` は「中の箱をどう並べるか」を決めるプロパティで、`flex` は「横一列に並べる」という値です。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: flex;
}
```

3冊が横に並びました。`display: flex;` を書いたのは外側の `.shelf` で、中の `.book` ではありません。並べる注文は、いつも**並べたいものを囲んでいる箱**に書きます。値は `flex` と正しく書きます。`flexbox` のような、ブラウザが知らない値は捨てられて、縦のままになります。

下の図は、`display: flex;` が無いときと、外側の `.shelf` に書いたときを見くらべたものです。

![display: flex; の有る無しを見くらべた図。なしでは外側の .shelf の中で3冊の .book が縦に積み重なり、ありでは文字の幅のまま左から横一列に並びます。](/lessons/day8-layout.svg)

## gap ですきまを作る

上の例では、本と本がくっついています。間にすきまを作るのが `gap`（ギャップ、すきま）です。`gap` も外側の箱に書きます。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: flex;
  gap: 16px;
}
```

本と本の間に、同じ幅のすきまができました。`gap` は箱と箱の**間**だけにでき、一番左と一番右のはしにはできません。値は `16px` のように、数と `px` で書きます。`gap: 16` のように `px` が無いと、ブラウザに捨てられます。

スマホのように画面の幅がせまいと、横に並べた箱が入りきらず、細くつぶれたり、画面からはみ出したりします。外側の箱に `flex-wrap: wrap;` を足すと、入りきらない箱は次の行へ回ります。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">吾輩は猫である</div>
  <div class="book">銀河鉄道の夜</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  width: 300px;
}
```

幅 300px の本棚に入りきらない本が、次の段に回りました。`flex-wrap: wrap;` の行を消して動かすと、5冊が1段につめこまれて、細く縦長になります。

## 表の枠線と border-collapse

表に線を引くときは、4日目の `border` を使います。`table`・`th`・`td` に、まとめて注文します。セレクタを `,`（カンマ）で区切ると、1つの `{ }` で、いくつものタグに同じ注文が届きます。

まず、太さだけを書いてみます。

```try
--- html
<table>
  <tr><th>本の名前</th><th>ページ数</th></tr>
  <tr><td>星の王子さま</td><td>160</td></tr>
  <tr><td>走れメロス</td><td>40</td></tr>
</table>
--- css
table, th, td {
  border: 1px;
}
```

線が出ません。`border` には、**線の種類**が要るからです。線の種類が無いと、ブラウザは「線なし」とみなします。4日目のとおり、太さ・線の種類・色の3つを書きます。

```try
--- html
<table>
  <tr><th>本の名前</th><th>ページ数</th></tr>
  <tr><td>星の王子さま</td><td>160</td></tr>
  <tr><td>走れメロス</td><td>40</td></tr>
</table>
--- css
table, th, td {
  border: 1px solid green;
}
```

今度は線が出ました。ただ、線が二重になっています。表のまわりの線と、マス1つ1つのまわりの線が、別々に引かれるからです。

二重の線を1本にまとめるのが `border-collapse`（ボーダー・コラプス、線をまとめる）です。`table` に `border-collapse: collapse;` と書きます。線を引くのではなく、まとめるだけなので、これだけを書いても線は出ません。

## やってみよう

1. 「display: flex で横に並べる」の例の `display: flex;` を消して動かしましょう。3冊が縦に戻ります。確かめたら元に戻します。
2. 「gap ですきまを作る」の例の `16px` を `40px` にして動かしましょう。次に `gap: 40;` と `px` を消して動かし、すきまが消えることを見ます。
3. 線が出た表の例の CSS の下に、`table { border-collapse: collapse; }` を足して動かしましょう。二重の線が1本になれば成功です。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
