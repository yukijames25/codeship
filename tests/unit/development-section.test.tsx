import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DevelopmentSection,
  MENTOR_CHANGED_LABEL,
  MENTOR_CHANGED_NOTE,
} from "@/app/mentor/learners/[id]/development-section";
import { phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";

const art = (id: string, body: string, at: string): ArtifactRow => ({
  id,
  phase: "plan",
  body,
  created_at: at,
});

describe("DevelopmentSection", () => {
  it("本文を Markdown として描かず文字のまま出す", () => {
    const statuses = phaseStatuses([art("a1", "# 見出し<script>", "2026-12-02T00:00:00Z")], []);
    const html = renderToStaticMarkup(<DevelopmentSection statuses={statuses} />);
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("<script>");
    expect(html).toContain("# 見出し&lt;script&gt;");
    expect(html).toContain("whitespace-pre-wrap");
  });

  it("unavailable のレビューはそれと分かる", () => {
    const review: ReviewRow = {
      id: "r1",
      artifact_id: "a1",
      phase: "plan",
      status: "unavailable",
      result: null,
      model: "m",
      created_at: "2026-12-02T00:01:00Z",
    };
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses([art("a1", "x", "2026-12-02T00:00:00Z")], [review])} />,
    );
    expect(html).toContain("AI のレビューを受けられなかった（unavailable）");
  });

  it("ok のレビューは基準ごとの判定・理由・問いと summary を出す", () => {
    const review: ReviewRow = {
      id: "r1",
      artifact_id: "a1",
      phase: "plan",
      status: "ok",
      result: {
        criteria: [{ id: "c1", verdict: "improve", reason: "理由ABC", question: "問いXYZ" }],
        summary: "まとめQQQ",
      },
      model: "m",
      created_at: "2026-12-02T00:01:00Z",
    };
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses([art("a1", "x", "2026-12-02T00:00:00Z")], [review])} />,
    );
    expect(html).toContain("理由ABC");
    expect(html).toContain("問いXYZ");
    expect(html).toContain("まとめQQQ");
  });

  it("版が無いフェーズはまだ書いていません", () => {
    const html = renderToStaticMarkup(<DevelopmentSection statuses={phaseStatuses([], [])} />);
    expect(html).toContain("まだ書いていません");
  });

  it("版の数を出す", () => {
    const statuses = phaseStatuses(
      [art("a1", "x", "2026-12-02T00:00:00Z"), art("a2", "y", "2026-12-03T00:00:00Z")],
      [],
    );
    const html = renderToStaticMarkup(<DevelopmentSection statuses={statuses} />);
    expect(html).toContain("2版");
  });
});

describe("DevelopmentSection の前の版", () => {
  const artifacts = [
    art("a1", "最初の企画AAA", "2026-12-02T00:00:00Z"),
    art("a2", "直した企画BBB", "2026-12-03T00:00:00Z"),
  ];
  const review: ReviewRow = {
    id: "r1",
    artifact_id: "a1",
    phase: "plan",
    status: "ok",
    result: { criteria: [{ id: "c1", verdict: "ok", reason: "古い版への理由OLD" }], summary: "古いまとめ" },
    model: "m",
    created_at: "2026-12-02T00:01:00Z",
  };

  it("前の版の本文と、その版へのレビューを読める", () => {
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses(artifacts, [review])} artifacts={artifacts} reviews={[review]} />,
    );
    expect(html).toContain("前の版（1）");
    expect(html).toContain("最初の企画AAA");
    expect(html).toContain("直した企画BBB");
    expect(html).toContain("古い版への理由OLD");
  });

  it("版が1つだけなら前の版は出さない", () => {
    const one = [artifacts[0]];
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses(one, [])} artifacts={one} reviews={[]} />,
    );
    expect(html).not.toContain("前の版");
  });

  it("レビューのあとに直した版は、前の版へのレビューを最新版のものとして出さない", () => {
    const review: ReviewRow = {
      id: "r1",
      artifact_id: "a1",
      phase: "plan",
      status: "ok",
      result: { criteria: [{ id: "c1", verdict: "ok", reason: "古い版の理由" }], summary: "古い版のまとめ" },
      model: "m",
      created_at: "2026-12-02T00:01:00Z",
    };
    const artifacts = [art("a1", "直す前", "2026-12-02T00:00:00Z"), art("a2", "直した後", "2026-12-03T00:00:00Z")];
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses(artifacts, [review])} artifacts={artifacts} reviews={[review]} />,
    );
    expect(html).toContain(MENTOR_CHANGED_LABEL);
    expect(html).toContain(MENTOR_CHANGED_NOTE);
    // 古いレビューは「前の版」の中にだけ出る（最新の AI レビューの欄より後ろ）
    const latestAt = html.indexOf("最新の AI レビュー");
    const olderAt = html.indexOf("前の版（1）");
    expect(html.indexOf("古い版のまとめ")).toBeGreaterThan(olderAt);
    expect(olderAt).toBeGreaterThan(latestAt);
  });

  it("最新版のレビューがあれば、直した印は出さない", () => {
    const review: ReviewRow = {
      id: "r2",
      artifact_id: "a1",
      phase: "plan",
      status: "unavailable",
      result: null,
      model: "m",
      created_at: "2026-12-02T00:01:00Z",
    };
    const html = renderToStaticMarkup(
      <DevelopmentSection statuses={phaseStatuses([art("a1", "x", "2026-12-02T00:00:00Z")], [review])} />,
    );
    expect(html).not.toContain(MENTOR_CHANGED_LABEL);
  });
});
