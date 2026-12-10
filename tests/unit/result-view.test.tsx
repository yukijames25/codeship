import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NextStep, ResultView, RunStepsNotice, type ResultViewData } from "@/app/assignments/[id]/result-view";
import { FIX_AND_RESUBMIT, RUN_STEPS_NOTICE } from "@/lib/screen-text";

function render(judgments: ResultViewData["judgments"]): string {
  return renderToStaticMarkup(<ResultView result={{ score: 7, maxScore: 10, status: "partial", judgments }} />);
}

describe("ResultView のメンターの判定", () => {
  const base = { criterionId: "r", condition: "考察が合っていない", label: "考察が合っている", explain: "e", deduct: 2 };
  it("メンターが判定した行には印とひとことを出す", () => {
    const html = render([{ ...base, status: "ok", by: "mentor", mentorNote: "自分の言葉で書けています" }]);
    expect(html).toContain("メンターが判定");
    expect(html).toContain("自分の言葉で書けています");
    const ng = render([{ ...base, status: "violated", by: "mentor", mentorNote: "もう一歩です" }]);
    expect(ng).toContain("メンターが判定");
    expect(ng).toContain("もう一歩です");
  });
  it("プログラムの判定には印を出さない", () => {
    expect(render([{ ...base, status: "ok" }])).not.toContain("メンターが判定");
  });
});

describe("ResultView の判定の行", () => {
  it("ok の行は label を出し、否定の condition を出さない", () => {
    const html = render([
      { criterionId: "a", condition: "見出し（h1）が書かれていない", label: "見出し（h1）が書かれている", explain: "e", deduct: 2, status: "ok" },
    ]);
    expect(html).toContain("見出し（h1）が書かれている");
    expect(html).not.toContain("見出し（h1）が書かれていない");
  });

  it("保留の行は label を出し、condition を出さない", () => {
    const html = render([
      { criterionId: "r", condition: "考察が、課題の内容と合っていない", label: "考察が、課題の内容と合っている", explain: "e", deduct: 2, status: "pending" },
    ]);
    expect(html).toContain("考察が、課題の内容と合っている");
    expect(html).not.toContain("合っていない");
  });

  it("violated の行は condition と explain を出し、label を出さない", () => {
    const html = render([
      { criterionId: "a", condition: "段落（p）が書かれていない", label: "段落（p）が書かれている", explain: "p を書きます。", deduct: 2, status: "violated" },
    ]);
    expect(html).toContain("段落（p）が書かれていない");
    expect(html).toContain("p を書きます。");
    expect(html).not.toContain("段落（p）が書かれている");
  });

  it("label の無い古い判定は condition を出す", () => {
    const html = render([
      { criterionId: "a", condition: "古いokの条件", explain: "e", deduct: 1, status: "ok" },
      { criterionId: "b", condition: "古い保留の条件", explain: "e", deduct: 1, status: "pending" },
      { criterionId: "c", condition: "古い減点の条件", explain: "e", deduct: 1, status: "violated" },
    ]);
    for (const s of ["古いokの条件", "古い保留の条件", "古い減点の条件"]) expect(html).toContain(s);
  });
});

describe("RunStepsNotice", () => {
  it("決まった文と、手の数だけの番号つきの行を出す", () => {
    const html = renderToStaticMarkup(
      <RunStepsNotice
        steps={[
          { kind: "fill", selector: "#item", value: "パン" },
          { kind: "click", selector: "#add" },
          { kind: "reload" },
        ]}
      />,
    );
    expect(html).toContain(RUN_STEPS_NOTICE);
    expect(RUN_STEPS_NOTICE).toBe("採点のために、自動で入力してボタンを押しました");
    expect(html.match(/<ol[\s>]/g)?.length).toBe(1);
    expect(html.match(/<li[\s>]/g)?.length).toBe(3);
    // セレクタはインラインコードで出し、値はエスケープされる
    expect(html).toContain('<code class="code-inline">#item</code>');
    expect(html).toContain("もう一度「実行」する（保存したデータはそのまま）");
  });
  it("値の < はエスケープして出す", () => {
    const html = renderToStaticMarkup(<RunStepsNotice steps={[{ kind: "fill", selector: "#a", value: "<b>x</b>" }]} />);
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("NextStep", () => {
  const next = { href: "/assignments/a2", label: "次へ: 課題『A2』" };
  const j = (status: "ok" | "pending" | "violated") => ({
    criterionId: status,
    condition: "c",
    explain: "e",
    deduct: 1,
    status,
  });

  it("✗ の行があれば、直して出し直せることを伝え、次へは控えめなリンクにする", () => {
    const html = renderToStaticMarkup(<NextStep judgments={[j("ok"), j("violated")]} next={next} />);
    expect(html).toContain(FIX_AND_RESUBMIT);
    expect(html).toContain('href="/assignments/a2"');
    expect(html).toContain("次へ: 課題『A2』");
    expect(html).not.toContain("btn-primary");
  });

  it("全部できていれば、次へを主なボタンにする", () => {
    const html = renderToStaticMarkup(<NextStep judgments={[j("ok")]} next={next} />);
    expect(html).not.toContain(FIX_AND_RESUBMIT);
    expect(html).toContain("btn-primary");
    expect(html).toContain('href="/assignments/a2"');
  });

  it("保留（暫定）だけなら、失敗に見せず次へを主なボタンにする", () => {
    const html = renderToStaticMarkup(<NextStep judgments={[j("ok"), j("pending")]} next={next} />);
    expect(html).not.toContain(FIX_AND_RESUBMIT);
    expect(html).toContain("btn-primary");
  });
});
