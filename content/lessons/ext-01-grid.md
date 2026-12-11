---
id: ext-01-grid
title: "列をそろえて並べる（display: grid）"
day: 8
order: 0
summary: "display: grid と grid-template-columns で、箱を決めた数の列にそろえて並べる書き方と、gap で縦と横のすきまを作る書き方を知ります"
track: extra
---
8日目は、`display: flex;` で箱を横一列に並べました。でも、カードを「2つずつ並べて、3つ目からは次の段へ」のように、**列の数をそろえて**並べたいときもあります。そのときに使うのが `display: grid;`（グリッド、方眼紙）です。

## display: grid だけでは変わらない

`grid` は、外側の箱を方眼紙のように、行と列のマスに区切る書き方です。flex と同じく、**並べたいものを囲んでいる外側の箱**に書きます。まず、`display: grid;` だけを書いてみます。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">銀河鉄道の夜</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: grid;
}
```

見た目は、何も書かないときと同じで、縦に4冊が積み重なっています。まちがいではありません。列の数をまだ決めていないので、方眼紙が**1列**のままだからです。

## grid-template-columns で列を決める

列の数と幅は、`grid-template-columns`（グリッド・テンプレート・カラムズ、列の作り方）で決めます。値には、列の幅を**半角スペースで区切って、列の数だけ**書きます。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">銀河鉄道の夜</div>
  <div class="book">吾輩は猫である</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
}
```

3列になり、4冊目からは次の段へ回りました。`fr`（フラクション、わけまえ）は「あまった幅を分ける割合」の単位です。`1fr 1fr 1fr` は、幅を3等分します。`2fr 1fr` なら、左の列が右の2倍の幅になります。`150px 1fr` のように、`px` とまぜてもかまいません。

同じ幅の列をいくつも書くときは、`repeat(3, 1fr)` とも書けます。「`1fr` を3回くり返す」という意味です。数と `fr` の間はあけません。`1fr1fr` のように列と列の間のスペースを忘れると、ブラウザに捨てられて、1列に戻ります。

## gap で縦と横のすきまを作る

8日目の `gap` は、grid でも使えます。grid では、**横のとなりとの間にも、上の段との間にも**、同じすきまができます。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">銀河鉄道の夜</div>
  <div class="book">吾輩は猫である</div>
</div>
--- css
.book {
  background-color: lightyellow;
  padding: 10px;
}

.shelf {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 12px;
}
```

`gap` も外側の `.shelf` に書きます。中の `.book` に書いても、すきまはできません。

## flex とのちがい

flex は「一列に流して並べる」書き方で、箱の幅は中身の長さで決まります。grid は「先に列を決めて、マスに入れていく」書き方で、どの段でも列の幅がそろいます。カードや写真のように、同じ形のものを何段も並べるときは grid が向いています。

## やってみよう

1. 2つ目の例の `1fr 1fr 1fr` を `1fr 1fr 1fr 1fr` にして動かしましょう。4列になり、段が減ります。
2. `2fr 1fr 1fr` にして動かし、左の列だけが広くなるのを見ます。
3. `grid-template-columns` の行を消して動かし、1列に戻ることを確かめます。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
