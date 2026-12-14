import Link from "next/link";

const START = "/development/start";

/**
 * ホームのどこに開発期の入口を出すか。
 * 基礎期で全部出したら「今日やること」の主ボタン（primary）、未提出があるうちは進み具合の副ボタン（secondary）。
 * 開発期に入ったら出さない。
 */
export function developmentEntry(inDevelopment: boolean, hasNextAssignment: boolean): "primary" | "secondary" | null {
  if (inDevelopment) return null;
  return hasNextAssignment ? "secondary" : "primary";
}

/** 基礎期の課題をすべて出したときの「今日やること」の中身。いちばん目立つ主ボタンで開発期へ案内する */
export function BasicsDone() {
  return (
    <div className="space-y-3">
      <p>基礎期の課題はすべて提出しました。次は開発期です。自分で作るアプリの企画から書きます</p>
      <p>
        <Link href={START} className="btn btn-primary">
          開発期へ進む<span aria-hidden="true"> →</span>
        </Link>
      </p>
    </div>
  );
}

/** 未提出の課題があるうちの、進み具合の欄の副ボタン（急がせずに入口だけ見せる） */
export function EnterDevelopmentButton() {
  return (
    <Link href={START} className="btn btn-secondary">
      開発期へ進む
    </Link>
  );
}
