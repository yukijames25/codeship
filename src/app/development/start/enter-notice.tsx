/** 開発期へ進む前の注意。一度進むと基礎期には戻れないことを、ボタンの前で必ず伝える。 */
export function EnterNotice({ unsubmitted }: { unsubmitted: number }) {
  return (
    <p className="panel border-l-4 border-l-warn px-4 py-3">
      {unsubmitted > 0 && <>未提出の課題が {unsubmitted} 個あります。</>}
      開発期へ進むと、基礎期には戻れません。基礎期の課題は、進んだあとも解けます
    </p>
  );
}
