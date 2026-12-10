"use client";

import { hintRemaining, loadHintConversation } from "@/app/development/project/hint-actions";
import { HintPanel, type HintActions } from "@/app/development/project/hint-panel";
import type { PhaseId } from "@/lib/content/phase";

// 企画・要件定義などの画面の「AI に相談」。実装の画面と同じ相談の欄（/api/hint）を、phase を付けて使う。
// AI が読むのは保存した最新の文章なので、送る前に待つ保存は無い。

const actions: HintActions = { loadHintConversation, hintRemaining };
const noFlush = async () => true;
const noOpenPath = () => null;

export function PhaseHint({ userId, phase }: { userId: string; phase: PhaseId }) {
  return <HintPanel userId={userId} actions={actions} phase={phase} flush={noFlush} getOpenPath={noOpenPath} />;
}
