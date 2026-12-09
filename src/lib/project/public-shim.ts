/**
 * 公開ページの HTML に差し込む、代わりの保存先（localStorage・sessionStorage・document.cookie）。
 *
 * 公開ページは CSP の sandbox（allow-same-origin なし）で、ページごとに不透明なオリジン（"null"）になる。
 * そのため本物の localStorage・sessionStorage・document.cookie は、さわるだけで SecurityError になる。
 * 初心者のコードが落ちないよう、本物が使えないときだけ、メモリ上の代わりに差しかえる
 * （ページを読みこみ直すと消える。ほかのページとは共有しない）。
 *
 * プレビュー（src/lib/runner/srcdoc.ts の makeStorage）とは分けている。あちらは採点のための記録・
 * 親への postMessage・容量の上限と組み合わさった大きな script の一部で、ここでは要らないものが多いため。
 *
 * 中身は決まった文字列だけ（学習者の HTML の中身は入れない）。`</script`・`<!--` を含まない。
 */
export const PUBLIC_SHIM_SCRIPT = `(function(){var w=window,d=document,O=Object;
function bad(f){try{f();return false}catch(e){return true}}
function mem(){var m=O.create(null),o=[],S=String;var s={
getItem:function(k){k=S(k);return k in m?m[k]:null},
setItem:function(k,v){k=S(k);if(!(k in m))o.push(k);m[k]=S(v)},
removeItem:function(k){k=S(k);if(k in m){delete m[k];o.splice(o.indexOf(k),1)}},
clear:function(){m=O.create(null);o=[]},
key:function(i){i=i>>>0;return i<o.length?o[i]:null}};
O.defineProperty(s,"length",{get:function(){return o.length}});return s}
["localStorage","sessionStorage"].forEach(function(n){
if(bad(function(){w[n].getItem("")})){var s=mem();try{O.defineProperty(w,n,{get:function(){return s},configurable:true})}catch(e){}}});
if(bad(function(){return d.cookie})){try{O.defineProperty(d,"cookie",{get:function(){return""},set:function(){},configurable:true})}catch(e){}}
})();`;

/** 差し込む script 要素（classic・inline） */
export const PUBLIC_SHIM_TAG = `<script>${PUBLIC_SHIM_SCRIPT}</script>`;

/** doctype の宣言（`<!doctype` から最初の `>` まで。大文字小文字は問わない） */
const DOCTYPE_RE = /^<!doctype[^>]*>/i;

/**
 * 先頭の doctype の終わりの位置。無ければ 0。
 * 前に BOM・空白・閉じたコメントがあってもよい（ブラウザと同じく、コメントは最初の `-->` で閉じる）。
 * 正規表現の繰り返しで探すと、`<!----><!---->…` のような中身で時間がかかりうるので、前から1回だけ読む。
 */
function leadingDoctypeEnd(html: string): number {
  let i = html.startsWith("\uFEFF") ? 1 : 0;
  for (;;) {
    while (i < html.length && /\s/.test(html[i])) i++;
    if (!html.startsWith("<!--", i)) break;
    const close = html.indexOf("-->", i + 4);
    if (close < 0) return 0;
    i = close + 3;
  }
  const m = DOCTYPE_RE.exec(html.slice(i, i + 1024));
  return m ? i + m[0].length : 0;
}

/**
 * 公開する HTML の、学習者のどの script よりも前に代わりの保存先を入れる。
 * doctype より前に script を置くと互換モード（quirks）になるので、先頭に doctype があればそのすぐあと、
 * 無ければいちばん前（パーサーが html・head を補って、その中に入る）。
 * 学習者の HTML は1文字も変えない（どんな `</script>`・大文字小文字でも、差し込む位置は先頭の doctype だけで決まる）。
 */
export function injectPublicShim(html: string): string {
  const at = leadingDoctypeEnd(html);
  return html.slice(0, at) + PUBLIC_SHIM_TAG + html.slice(at);
}
