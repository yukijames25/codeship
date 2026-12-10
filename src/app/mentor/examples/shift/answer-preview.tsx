"use client";

import { PreviewPane } from "@/app/development/project/preview-pane";
import type { ProjectFiles } from "@/lib/project/files";

/** 答えのアプリのプレビュー（今のプレビューと同じ sandbox の iframe）。保存はメンター自身のプロジェクトと分ける */
export const ANSWER_SANDBOX_KEY = "answer:shift";

export function AnswerPreview({ userId, files }: { userId: string; files: ProjectFiles }) {
  return <PreviewPane userId={userId} getFiles={() => files} storageKey={ANSWER_SANDBOX_KEY} />;
}
