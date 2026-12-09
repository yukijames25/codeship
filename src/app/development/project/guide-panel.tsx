import Link from "next/link";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import type { ProjectGuide, ProjectGuideStep } from "@/lib/project/templates";

/** 関係する課題・解説の題名（id → 題名）。無い id は id のまま出す */
export type RelatedTitles = { assignments: Record<string, string>; lessons: Record<string, string> };

/**
 * YAML の折りたたみ（>-）で行をつなぐと、日本語の文のあいだに空白が入る。全角の文字どうしのあいだの空白を取る
 * （英数字のあいだの空白や、コードの中は変えない）。
 */
export function joinJapaneseLines(text: string): string {
  return text.replace(/(?<=[^\x00-\x7F])[ \n]+(?=[^\x00-\x7F])/g, "");
}

/** 道すじの文。``` で囲んだ部分はコードのかたまり、`…` はインラインコードにする（生の HTML は使わない） */
export function GuideText({ text }: { text: string }) {
  const parts: { code: boolean; text: string }[] = [];
  const re = /```[^\n]*\n([\s\S]*?)```/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ code: false, text: joinJapaneseLines(text.slice(last, m.index)) });
    parts.push({ code: true, text: m[1].replace(/\n$/, "") });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ code: false, text: joinJapaneseLines(text.slice(last)) });
  return (
    <>
      {parts.map((p, i) =>
        p.code ? (
          <pre key={i} className="my-1 overflow-x-auto rounded bg-surface px-3 py-2 font-mono text-sm">
            <code>{p.text}</code>
          </pre>
        ) : (
          <InlineCodeText key={i} text={p.text} />
        ),
      )}
    </>
  );
}

/** 部品の出どころを、初めての人にも分かることばにする */
export function partSource(from: string): string {
  if (from === "backend") return "保存先（backend）のメソッド";
  if (from === "supabase-js") return "Supabase の部品（ネットから読みこむ）";
  return from;
}

/**
 * 「作り方の道すじ」。ステップごとに開いたり閉じたりできる。
 * 見出し（道すじの題名）は外側（ProjectEditor の summary）に出す。
 */
export function GuidePanel({ guide, relatedTitles }: { guide: ProjectGuide; relatedTitles: RelatedTitles }) {
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed">{joinJapaneseLines(guide.intro)}</p>
      <ol className="grid gap-2 lg:grid-cols-2 lg:items-start">
        {guide.steps.map((step, i) => (
          <li key={step.id}>
            <GuideStep step={step} no={i + 1} relatedTitles={relatedTitles} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function GuideStep({ step, no, relatedTitles }: { step: ProjectGuideStep; no: number; relatedTitles: RelatedTitles }) {
  const related = [
    ...step.related.assignments.map((id) => ({
      key: `a:${id}`,
      href: `/assignments/${encodeURIComponent(id)}`,
      label: `課題: ${relatedTitles.assignments[id] ?? id}`,
    })),
    ...step.related.lessons.map((id) => ({
      key: `l:${id}`,
      href: `/lessons/${encodeURIComponent(id)}`,
      label: `解説: ${relatedTitles.lessons[id] ?? id}`,
    })),
  ];
  return (
    <details className="group/step panel">
      <summary className="flex min-h-11 cursor-pointer items-baseline gap-2 px-3 py-3 font-bold">
        <span
          aria-hidden="true"
          className="inline-block text-xs text-accent transition-transform group-open/step:rotate-90"
        >
          ▶
        </span>
        <span className="meta shrink-0 font-normal whitespace-nowrap">ステップ{no}</span>
        <span>{step.title}</span>
      </summary>
      <div className="space-y-4 border-t border-line px-3 py-3 text-sm leading-relaxed">
        <div>
          <h4 className="font-bold">目指すこと</h4>
          <div>
            <GuideText text={step.goal} />
          </div>
        </div>

        <div>
          <h4 className="font-bold">ヒント</h4>
          <ul className="ml-5 list-disc space-y-2">
            {step.hints.map((h, j) => (
              <li key={j} className="break-words">
                <GuideText text={h} />
              </li>
            ))}
          </ul>
        </div>

        {step.parts.length > 0 && (
          <div>
            <h4 className="font-bold">使う部品</h4>
            <ul className="space-y-2">
              {step.parts.map((p) => (
                <li key={`${p.from}:${p.name}`} className="rounded border border-line bg-surface px-3 py-2">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <code className="font-mono font-bold break-all">{p.name}</code>
                    <span className="meta text-xs break-all">{partSource(p.from)}</span>
                  </p>
                  <p className="mt-1">
                    <span className="meta">呼び方: </span>
                    <code className="code-inline break-all">{p.call}</code>
                  </p>
                  <p className="mt-1">
                    <span className="meta">返るもの: </span>
                    <InlineCodeText text={p.returns} />
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {related.length > 0 && (
          <div>
            <h4 className="font-bold">見返すとよい課題・解説</h4>
            <p className="meta text-xs">リンクは別のタブで開きます（書いている途中の画面はそのまま残ります）。</p>
            <ul className="ml-5 list-disc space-y-1">
              {related.map((r) => (
                <li key={r.key} className="break-words">
                  <Link href={r.href} target="_blank" rel="noreferrer" className="text-link underline underline-offset-4">
                    {r.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded border-l-4 border-l-ok bg-surface px-3 py-2">
          <h4 className="font-bold">できたと分かること</h4>
          <ul className="ml-5 list-disc space-y-1">
            {step.done_check.map((c, j) => (
              <li key={j}>
                <GuideText text={c} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}
