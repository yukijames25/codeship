---
id: ext-02-media
title: 画面の幅で並べ方を変える（@media）
day: 8
order: 2
summary: "grid-template-columns で列の数を決め、@media (min-width: …) で広い画面のときだけ2列にする書き方を知ります"
track: extra
---
スマホで見るページは、横の幅がせまいです。カードを2列に並べると、1枚1枚が細くなって読みにくくなります。そこで、**せまいときは1列、広いときは2列**のように、画面の幅で注文を切りかえます。そのための書き方が `@media`（メディア）です。

## grid-template-columns で列の数を決める

箱を表のように並べる書き方に `display: grid;`（グリッド）があります。外側の箱に `display: grid;` を書くと、中の箱は、はじめは1列に並びます。列の数は `grid-template-columns`（グリッド・テンプレート・カラムズ）で決めます。値には、列の幅を半角スペースで区切って並べます。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">銀河鉄道の夜</div>
</div>
--- css
.shelf {
  display: grid;
  gap: 8px;
  grid-template-columns: 1fr 1fr;
}

.book {
  background-color: lightyellow;
  padding: 10px;
}
```

`1fr`（エフアール）は「空いている幅を分けた1つ分」です。`1fr 1fr` と2つ書くと、幅を半分ずつに分けた2列になります。書くのは、本を囲んでいる外側の `.shelf` です。`.book` に書いても列は増えません。

## @media で広いときだけの注文を書く

`@media (min-width: 400px) { … }` と書くと、`{ }` の中の注文は、**画面の幅が400px以上のときだけ**届きます。`min-width` は「いちばん小さい幅」という意味です。

```try
--- html
<div class="shelf">
  <div class="book">星の王子さま</div>
  <div class="book">走れメロス</div>
  <div class="book">坊っちゃん</div>
  <div class="book">銀河鉄道の夜</div>
</div>
--- css
.shelf {
  display: grid;
  gap: 8px;
}

.book {
  background-color: lightyellow;
  padding: 10px;
}

@media (min-width: 400px) {
  .shelf {
    grid-template-columns: 1fr 1fr 1fr;
  }
}
```

外の `.shelf` は1列のままです。`@media` の中の `.shelf` が、広いときだけ3列に上書きします。せまい画面の形を先に書き、広いときの注文をあとから足す、という順番です。

![@media (min-width: 400px) の切りかわりを見くらべた図。幅が400pxより小さいときは本が1列に4冊並び、400px以上のときは3列に並びます。](/lessons/ext-02-media.svg)

## 数を変えて確かめる

ここでの「画面の幅」は、実行結果の枠の幅です。上の例の `400px` を、`100px` や `2000px` に変えて動かすと、列の数が変わります。数を変えて動かせば、パソコンでもスマホでの見え方をためせます。

`max-width`（いちばん大きい幅）もあります。`@media (max-width: 400px)` は「400px以下のとき」です。`min-width` とは向きが逆なので、まちがえると、せまいときのほうが列が多くなります。

## { } が2重になる

`@media` の `{ }` の中に、いつもの `.shelf { … }` が入るので、`{ }` が2重になります。閉じる `}` も2つ要ります。中の注文は字下げしておくと、どこまでが `@media` の中か、見て分かります。

次のような書きまちがいがあると、`@media` はまるごと捨てられ、ずっと1列のままです。

- `400 px` のように、数と `px` の間をあける。`400` のように `px` を書かない。
- `( )` や `:` を全角で打つ。`( )` を書かない。

また、`@media` を外の `.shelf` より上に書くと、あとに書いた外の注文が勝つことがあります。`@media` は、いつもいちばん下に書きましょう。

## やってみよう

1. 「@media で広いときだけの注文を書く」の例の `400px` を `100px` にして動かし、3列になるのを見ましょう。次に `2000px` にして、1列に戻るのを見ます。
2. `min-width` を `max-width` に変えて、`100px` と `2000px` で動かしましょう。列の数が 1. と逆になります。
3. `@media` の中の `1fr 1fr 1fr` を `2fr 1fr 1fr` にして、左の列だけ2倍の幅になるのを見ましょう。

うまくいかなくなったら、「元に戻す」で最初の形に戻せます。
