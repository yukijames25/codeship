import Link from "next/link";
import type { ProjectGuide } from "@/lib/project/guide-types";

/**
 * 「作り方の道すじ」。ステップごとに開いたり閉じたりできる。
 * relatedLinks: 関係する課題・解説の id → リンク先と題名。無い id は文字だけで出す。
 */
export type RelatedLinks = Record<string, { href: string; title: string }>;

export function GuidePanel({
  guide,
  relatedLinks,
  showHeading = true,
}: {
  guide: ProjectGuide;
  relatedLinks: RelatedLinks;
  /** 見出しを出す（外側に見出しがあるときは false） */
  showHeading?: boolean;
}) {
  return (
    <div className="space-y-3">
      {showHeading && <h2 className="text-lg font-bold">作り方の道すじ</h2>}
      <p className="meta">上から順に進めると、アプリが少しずつできあがります。ステップを押すと中身が開きます。</p>
      {guide.steps.length === 0 ? (
        <p className="meta">道すじはまだありません</p>
      ) : (
        <ol className="space-y-2">
          {guide.steps.map((step, i) => (
            <li key={step.id}>
              <details className="group/step panel">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 font-bold">
                  <span aria-hidden="true" className="inline-block text-xs text-accent transition-transform group-open/step:rotate-90">▶</span>
                  <span className="meta font-normal">{i + 1}.</span>
                  <span>{step.title}</span>
                </summary>
                <div className="space-y-3 border-t border-line px-3 py-3 text-sm leading-relaxed">
                  <p>
                    <span className="font-bold">目指すこと: </span>
                    {step.goal}
                  </p>
                  {step.hints.length > 0 && (
                    <div>
                      <p className="font-bold">ヒント</p>
                      <ul className="ml-5 list-disc space-y-1">
                        {step.hints.map((h, j) => (
                          <li key={j}>{h}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {step.parts.length > 0 && (
                    <p>
                      <span className="font-bold">使う部品: </span>
                      {step.parts.map((p, j) => (
                        <code key={j} className="mr-2 rounded bg-surface-line px-1 break-all">
                          {p}
                        </code>
                      ))}
                    </p>
                  )}
                  {step.related.length > 0 && (
                    <div>
                      <p className="font-bold">ふり返るとよい課題・解説</p>
                      <ul className="ml-5 list-disc space-y-1">
                        {step.related.map((id) => (
                          <li key={id} className="break-all">
                            {relatedLinks[id] ? (
                              <Link href={relatedLinks[id].href} className="text-link underline underline-offset-4">
                                {relatedLinks[id].title}
                              </Link>
                            ) : (
                              id
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="rounded border-l-4 border-l-ok bg-surface px-3 py-2">
                    <span className="font-bold">できたかの確かめ方: </span>
                    {step.done_check}
                  </p>
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
