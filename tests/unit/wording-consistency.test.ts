import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

/** 学習者が見る画面（src/ の app と lib）のファイルを全部集める */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const files = [...sourceFiles("src/app"), ...sourceFiles("src/lib")]
  // メンターの画面は学習者の画面ではないので、ここでは見ない
  .filter((f) => !f.includes(join("src", "app", "mentor")));

function filesContaining(word: string): string[] {
  return files.filter((f) => readFileSync(f, "utf8").includes(word));
}

describe("同じ意味のことばは、画面ごとに同じ言い方にする", () => {
  test("ページの読みこみ直しは「読みこみ直す」（「再読み込み」「読み込み直」は使わない）", () => {
    expect(filesContaining("再読み込み")).toEqual([]);
    expect(filesContaining("読み込み直")).toEqual([]);
  });

  test("ボタンの名前は「」で囲む（［］は使わない）", () => {
    expect(filesContaining("［実行］")).toEqual([]);
    expect(filesContaining("［提出］")).toEqual([]);
  });

  test("ホームへのリンクは「ホームへ戻る」", () => {
    expect(filesContaining("ホームにもどる")).toEqual([]);
  });

  test("目標の日は「目標の終了日」と呼ぶ", () => {
    expect(filesContaining("目標日を")).toEqual([]);
  });

  test("待ちの表示とやめるボタンは「保存しています…」「やめる」", () => {
    expect(filesContaining("保存中…")).toEqual([]);
    expect(filesContaining("キャンセル")).toEqual([]);
  });
});
