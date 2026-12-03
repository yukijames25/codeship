/**
 * 画面の中にある「まだ保存できていない内容」の登録先（ブラウザの中だけで使う）。
 * 課題の編集画面が登録し、ログアウトボタンなど別の部品が、離れる前に保存を待つのに使う。
 */
export interface PendingSaveSource {
  /** 未保存の変更、または結果待ちの保存があるか */
  hasUnsaved: () => boolean;
  /** 未保存の内容を送り、終わるまで待つ。全部保存できたら true */
  settle: () => Promise<boolean>;
}

const sources = new Set<PendingSaveSource>();

/** 登録する。戻り値を呼ぶと登録を外す。 */
export function registerPendingSaves(source: PendingSaveSource): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

export function hasUnsavedEdits(): boolean {
  for (const s of sources) if (s.hasUnsaved()) return true;
  return false;
}

/** すべての保存を待つ。timeoutMs 以内に全部保存できたら true。 */
export async function settlePendingSaves(timeoutMs: number): Promise<boolean> {
  if (sources.size === 0) return true;
  const all = Promise.all([...sources].map((s) => s.settle().catch(() => false))).then((oks) => oks.every(Boolean));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([all, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
