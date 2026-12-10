import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  latestSubmissionId,
  NextStep,
  ResultView,
  RunStepsNotice,
  type ResultViewData,
} from "@/app/assignments/[id]/result-view";
import type { AiTry, Judgment } from "@/lib/grading/grade";
import {
  AI_JUDGED_LABEL,
  AI_VIOLATED_HINT,
  FIX_AND_RESUBMIT,
  REFLECTION_GRADING,
  REFLECTION_RETRY_BUTTON,
  RUN_STEPS_NOTICE,
} from "@/lib/screen-text";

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

describe("ResultView の考察の AI の判定", () => {
  const createdAt = "2026-12-10T03:00:00.000Z";
  const T0 = Date.parse(createdAt);
  const at = (ms: number) => new Date(T0 + ms);
  const code: Judgment = { criterionId: "h1", condition: "見出しが無い", label: "見出しがある", explain: "e", deduct: 2, status: "ok" };
  const refl = (over: Partial<Judgment>): Judgment => ({
    criterionId: "r",
    condition: "考察が合っていない",
    label: "考察が合っている",
    explain: "問いに答えます。",
    deduct: 3,
    status: "pending",
    ...over,
  });
  const tryAt = (ms: number, result: AiTry["result"]): AiTry => {
    const d = at(ms);
    return { at: d.toISOString(), on: "2026-12-10", result };
  };
  function view(
    j: Judgment,
    opts: { now?: Date; onRetry?: () => void; retrying?: boolean; viewer?: "learner" | "mentor" } = {},
  ): string {
    const status = j.status === "pending" ? "partial" : "graded";
    return renderToStaticMarkup(
      <ResultView
        result={{ score: 7, maxScore: 10, status, judgments: [code, j], createdAt }}
        now={opts.now ?? at(5_000)}
        onRetry={opts.onRetry}
        retrying={opts.retrying}
        viewer={opts.viewer}
      />,
    );
  }
  const noop = () => {};

  it("by: ai の ✓ の行に「AI が読みました」と note", () => {
    const html = view(refl({ status: "ok", by: "ai", note: "自分のコードの言葉で書けています" }));
    expect(html).toContain(AI_JUDGED_LABEL);
    expect(html).toContain("自分のコードの言葉で書けています");
    expect(html).not.toContain(AI_VIOLATED_HINT);
  });

  it("by: ai の ✗ の行に AI_VIOLATED_HINT", () => {
    const html = view(refl({ status: "violated", by: "ai", note: "問いの答えが書かれていません" }));
    expect(html).toContain(AI_JUDGED_LABEL);
    expect(html).toContain("問いの答えが書かれていません");
    expect(html).toContain(AI_VIOLATED_HINT);
  });

  it("by: rule の ✗ に「考察が書かれていません」", () => {
    const html = view(refl({ status: "violated", by: "rule", note: "考察が書かれていません" }));
    expect(html).toContain("考察が書かれていません");
    expect(html).not.toContain(AI_JUDGED_LABEL);
    expect(html).not.toContain(AI_VIOLATED_HINT);
  });

  it("canRetry の保留の行にだけボタンが出る（day・mentor・running では出ない）", () => {
    const retry = view(refl({ aiTries: [tryAt(1_000, "timeout")] }), { onRetry: noop });
    expect(retry).toContain(REFLECTION_RETRY_BUTTON);
    expect(retry).toContain("考察の採点がまだです");
    expect(retry.match(/<button/g)?.length).toBe(1);

    const day = view(refl({ aiTries: [tryAt(1_000, "daily_cap")] }), { onRetry: noop });
    expect(day).not.toContain(REFLECTION_RETRY_BUTTON);
    expect(day).toContain("今日は考察の自動の採点ができません");

    const mentor = view(refl({ aiTries: [tryAt(1_000, "no_key")] }), { onRetry: noop });
    expect(mentor).not.toContain(REFLECTION_RETRY_BUTTON);
    expect(mentor).toContain("考察はメンターが読んで判定します");

    const running = view(refl({ aiTries: [tryAt(1_000, "running")] }), { onRetry: noop });
    expect(running).not.toContain(REFLECTION_RETRY_BUTTON);
    expect(running).toContain(REFLECTION_GRADING);

    const judged = view(refl({ status: "ok", by: "ai", note: "n" }), { onRetry: noop });
    expect(judged).not.toContain("<button");
  });

  it("onRetry が無い（メンターの画面・古い履歴）→ canRetry でもボタンは出ない", () => {
    const html = view(refl({ aiTries: [tryAt(1_000, "timeout")] }));
    expect(html).not.toContain(REFLECTION_RETRY_BUTTON);
    // 押せないボタンを求める文も出さない
    expect(html).not.toContain(`［${REFLECTION_RETRY_BUTTON}］`);
  });

  it("押している間は「採点しています…」で押せない", () => {
    const html = view(refl({ aiTries: [tryAt(1_000, "timeout")] }), { onRetry: noop, retrying: true });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>採点しています…<\/button>/);
    expect(html).not.toContain(`>${REFLECTION_RETRY_BUTTON}<`);
  });

  it("viewer=mentor → AI_JUDGED_LABEL と note は出るが AI_VIOLATED_HINT は出ない", () => {
    const html = view(refl({ status: "violated", by: "ai", note: "問いの答えが無い" }), { viewer: "mentor" });
    expect(html).toContain(AI_JUDGED_LABEL);
    expect(html).toContain("問いの答えが無い");
    expect(html).not.toContain(AI_VIOLATED_HINT);
    const pending = view(refl({ aiTries: [tryAt(1_000, "rate_limited_minute")] }), { viewer: "mentor", now: at(120_000) });
    expect(pending).not.toContain(REFLECTION_RETRY_BUTTON);
    expect(pending).toContain("暫定 7/10点（考察はメンターが読んで判定します）");
  });

  it("running の行: now = at + 69 秒 → 「採点しています…」でボタン無し / now = at + 71 秒 → ボタンが出る", () => {
    const j = refl({ aiTries: [tryAt(1_000, "running")] });
    const before = view(j, { onRetry: noop, now: at(1_000 + 69_000) });
    expect(before).toContain(REFLECTION_GRADING);
    expect(before).not.toContain(REFLECTION_RETRY_BUTTON);
    const after = view(j, { onRetry: noop, now: at(1_000 + 71_000) });
    expect(after).toContain(REFLECTION_RETRY_BUTTON);
  });

  it("retryWaiting → ボタンの場所に「採点しています…」（role=status）でボタンは無い", () => {
    const j = refl({ aiTries: [tryAt(1_000, "timeout")] });
    const html = renderToStaticMarkup(
      <ResultView
        result={{ score: 7, maxScore: 10, status: "partial", judgments: [code, j], createdAt }}
        now={at(5_000)}
        retryWaiting
      />,
    );
    expect(html).toContain(`<p role="status">${REFLECTION_GRADING}</p>`);
    expect(html).not.toContain("<button");
  });

  it("server の描画（now なし・hydrate 前）では再採点のボタンも「押してください」の文も出さない", () => {
    const j = refl({ aiTries: [tryAt(1_000, "timeout")] });
    const html = renderToString(
      <ResultView
        result={{ score: 7, maxScore: 10, status: "partial", judgments: [code, j], createdAt }}
        onRetry={noop}
      />,
    );
    expect(html).not.toContain("<button");
    expect(html).not.toContain(`［${REFLECTION_RETRY_BUTTON}］`);
    expect(html).toContain("考察はメンターが読んで判定します");
  });

  it("minute の行: 60 秒たつまではボタン無し、たったら出る", () => {
    const j = refl({ aiTries: [tryAt(1_000, "rate_limited_minute")] });
    const before = view(j, { onRetry: noop, now: at(30_000) });
    expect(before).toContain("1 分ほど待ってから");
    expect(before).not.toContain("<button");
    expect(view(j, { onRetry: noop, now: at(61_001) })).toContain(REFLECTION_RETRY_BUTTON);
  });
});

describe("latestSubmissionId（ボタンを渡すのは、いちばん新しい提出だけ）", () => {
  const h = (id: string, createdAt: string) => ({ id, createdAt });
  it("createdAt が最も新しいもの", () => {
    expect(latestSubmissionId([h("b", "2026-12-09T00:00:00Z"), h("a", "2026-12-10T00:00:00Z")])).toBe("a");
  });
  it("同じ時刻なら id が大きいもの", () => {
    expect(latestSubmissionId([h("a", "2026-12-10T00:00:00Z"), h("c", "2026-12-10T00:00:00Z"), h("b", "2026-12-10T00:00:00Z")])).toBe("c");
  });
  it("履歴が無ければ null", () => {
    expect(latestSubmissionId([])).toBeNull();
  });
});
