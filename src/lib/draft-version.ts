/** 下書き保存（saveDraft）の結果。クライアントとサーバーで共有する。 */
export type SaveDraftResult =
  | { ok: true; savedAt: string }
  /**
   * showToUser: 学習者が自分で直せる理由（文字数オーバー・ログイン切れ・別タブでの保存）なら true。画面に message をそのまま見せる。
   * conflict: 別の画面（タブ）でもっと新しい内容が保存されていたので、上書きしなかった。
   */
  | { ok: false; message: string; showToUser: boolean; conflict?: boolean };

export interface VersionedSave<D> {
  /** 保存する。衝突のあとは送らずに null を返す。 */
  save: (draft: D) => Promise<SaveDraftResult | null>;
  /** 次の保存で「この版を元にした」と伝える updated_at（下書きが無ければ null） */
  base: () => string | null;
  /** 別の画面での保存と衝突したか */
  inConflict: () => boolean;
}

/**
 * 下書き保存の楽観的排他制御（クライアント側）。
 * - 読み込んだとき（または最後に保存できたとき）の updated_at を覚えておき、保存のたびに送る。
 *   サーバーは保存済みの updated_at が違えば（ほかで新しく保存されていれば）上書きしない。
 * - 保存は1つずつ順に送る。前の保存が返した savedAt を次の基準にするため（自分の保存と衝突しないように）。
 * - 衝突したら onConflict を呼び、以後は何も送らない。
 */
export function createVersionedSave<D>(
  send: (draft: D, baseUpdatedAt: string | null) => Promise<SaveDraftResult>,
  initialBase: string | null,
  onConflict?: () => void,
): VersionedSave<D> {
  let base = initialBase;
  let conflict = false;
  let queue: Promise<unknown> = Promise.resolve();

  async function sendOne(draft: D): Promise<SaveDraftResult | null> {
    if (conflict) return null;
    let result: SaveDraftResult;
    try {
      result = await send(draft, base);
    } catch {
      result = { ok: false, message: "", showToUser: false };
    }
    if (result.ok) {
      base = result.savedAt;
    } else if (result.conflict) {
      conflict = true;
      onConflict?.();
    }
    return result;
  }

  function save(draft: D): Promise<SaveDraftResult | null> {
    const p = queue.then(() => sendOne(draft));
    queue = p.catch(() => undefined);
    return p;
  }

  return { save, base: () => base, inConflict: () => conflict };
}
