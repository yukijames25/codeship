import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EnterNotice } from "@/app/development/start/enter-notice";
import { BasicsNextLink } from "@/app/basics-next-link";

const text = (html: string) => html.replaceAll("<!-- -->", "").replace(/<[^>]+>/g, "");

describe("EnterNotice（開発期へ進む前の注意）", () => {
  it("未提出の課題があるときは、個数と「基礎期には戻れません」を出す", () => {
    const t = text(renderToStaticMarkup(<EnterNotice unsubmitted={5} />));
    expect(t).toContain("未提出の課題が 5 個あります");
    expect(t).toContain("基礎期には戻れません");
    expect(t).toContain("基礎期の課題は、進んだあとも解けます");
  });

  it("全部提出していても「基礎期には戻れません」は出す", () => {
    const t = text(renderToStaticMarkup(<EnterNotice unsubmitted={0} />));
    expect(t).not.toContain("未提出");
    expect(t).toContain("基礎期には戻れません");
  });
});

describe("BasicsNextLink（開発期のホームで基礎期の続きを案内）", () => {
  it("次の課題があれば、日数と題名で課題へリンクする", () => {
    const html = renderToStaticMarkup(<BasicsNextLink next={{ id: "a05", title: "ボタンを作る", day: 5 }} />);
    expect(html).toContain('href="/assignments/a05"');
    expect(text(html)).toContain("基礎期の続き: 5日目 ボタンを作る");
  });

  it("次の課題が無ければ何も出さない", () => {
    expect(renderToStaticMarkup(<BasicsNextLink next={null} />)).toBe("");
  });
});
