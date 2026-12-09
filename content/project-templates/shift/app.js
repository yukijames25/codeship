// シフト管理アプリ
// 名前の暗号化と保存は、lib/ の部品がやってくれます。lib/ の中は書きかえません。
// 作り方の道すじ（ステップ）は、エディタの横に出ています。

// 部品を読みこむ。ここに名前が書いてある関数は、このファイルの中でそのまま使えます
// （使うものだけ残してかまいません）
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { createLocalBackend } from "./lib/local-backend.js";
import { addShift, addStaff, listStaffNames, setupWorkspace, unlock } from "./lib/store.js";
import { createSupabaseBackend } from "./lib/supabase-backend.js";

// ステップ1: ここに書く（画面の部品を取り出して、メッセージを出してみる）

// ステップ2: ここに書く（お試しモードで、合言葉を決める）

// ステップ3: ここに書く（合言葉を入れて、ひらく）

// ステップ4: ここに書く（名前を足す）

// ステップ5: ここに書く（シフトを足して、一覧を出す）

// ステップ6: ここに書く（Supabase でログインする）
// Supabase の部品はネットから読みこみます。ステップ6になったら、次の行の先頭の // を消して、上の import の並びに移します
// import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

// ステップ7: 公開する（コードより、確かめることが中心です）
