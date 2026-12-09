"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createProject } from "@/app/development/project/actions";
import type { TemplateId } from "@/lib/project/templates";

const CHOICES: { id: TemplateId; title: string; body: string }[] = [
  {
    id: "shift",
    title: "シフト管理のひな形から始める",
    body: "シフト管理アプリの土台（画面・保存のしくみ・暗号化の部品）が入った状態から始めます。迷ったらこちらがおすすめです。",
  },
  {
    id: "empty",
    title: "空から始める",
    body: "ほぼ空の index.html・style.css・app.js から、自分で全部作ります。",
  },
];

const CREATE_FAILED = "プロジェクトを作れませんでした。時間をおいてもう一度お試しください";

/** プロジェクトがまだ無いときに出す。どちらかを選ぶとプロジェクトを作り、編集の画面にする */
export function StartForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<TemplateId | null>(null);
  const [error, setError] = useState<string | null>(null);

  function start(id: TemplateId) {
    if (pending) return;
    setChosen(id);
    setError(null);
    startTransition(async () => {
      try {
        const r = await createProject(id);
        if (!r.ok) {
          setError(r.message);
          return;
        }
        router.refresh();
      } catch {
        setError(CREATE_FAILED);
      }
    });
  }

  return (
    <section aria-labelledby="start-heading" className="space-y-4">
      <h2 id="start-heading" className="section-title">
        どこから始めますか
      </h2>
      <p>あとから変えることはできません（中身はいつでも自由に書きかえられます）。</p>
      <ul className="grid gap-4 sm:grid-cols-2">
        {CHOICES.map((c) => (
          <li key={c.id} className="panel flex flex-col gap-3 px-4 py-4">
            <h3 className="font-bold">{c.title}</h3>
            <p className="flex-1 text-sm">{c.body}</p>
            <button
              type="button"
              onClick={() => start(c.id)}
              disabled={pending}
              className={`btn min-h-11 ${c.id === "shift" ? "btn-primary" : "btn-secondary"}`}
            >
              {pending && chosen === c.id ? "準備しています…" : c.id === "shift" ? "ひな形で始める" : "空で始める"}
            </button>
          </li>
        ))}
      </ul>
      <p role="alert" className="text-ng">
        {error}
      </p>
    </section>
  );
}
