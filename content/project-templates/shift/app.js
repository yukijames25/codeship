// シフト管理アプリ
// 名前の暗号化と保存は、lib/ の部品がやってくれます。lib/ の中は書きかえません。
// 作り方の道すじ（ステップ）は、エディタの横に出ています。

// 部品を読みこむ。ここに名前が書いてある関数は、このファイルの中でそのまま使えます
// （あとのステップで使う部品の名前も、はじめから入れてあります。使うものだけ残してかまいません）
// ここにある名前と同じ名前の変数や関数は、自分で作らないでください（「has already been declared」で全部止まります）
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { createLocalBackend } from "./lib/local-backend.js";
import { addShift, addStaff, listStaffNames, setupWorkspace, unlock, getMe, setTrialRole, claimStaff, listPeriods, addPeriod, setPeriodDeadline, addMyShift, listMyShifts, cancelMyShift, getEntryStatus, setWeekdayRequired, setDayRequired, clearDayRequired, listDayBoard, listAllShifts, cutShift, changeShiftTime } from "./lib/store.js";
import { createSupabaseBackend } from "./lib/supabase-backend.js";

// ステップ1: ここに書く（画面の部品を取り出して、メッセージを出してみる）

// ステップ2: ここに書く（お試しモードで、合言葉を決める）

// ステップ3: ここに書く（合言葉を入れて、ひらく）

// ステップ4: ここに書く（名前を足す）

// ステップ5: ここに書く（シフトを足して、一覧を出す）

// ステップ6: ここに書く（店長とスタッフを切りかえる）

// ステップ7: ここに書く（自分の名前をえらぶ）

// ステップ8: ここに書く（店長: 受付の期間をつくる・えらぶ）

// ステップ9: ここに書く（自分のシフトを入れる・自分の分だけ見る）

// ステップ10: ここに書く（みんなのシフトと、足りない人数）

// ステップ11: ここに書く（自分のシフトを取り消す）

// ステップ12: ここに書く（しめきりで、入力の欄を隠す）

// ステップ13: ここに書く（店長: 必要な人数を、曜日と日で決める）

// ステップ14: ここに書く（店長がシフトを削る）

// ステップ15: ここに書く（Supabase でログインする）
// Supabase の部品はネットから読みこみます。このステップになったら、次の行の先頭の // を消して、上の import の並びに移します
// import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

// ステップ16: 公開する（コードより、確かめることが中心です）
