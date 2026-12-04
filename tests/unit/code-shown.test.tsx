import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeShown } from "@/app/mentor/learners/[id]/code-shown";

describe("CodeShown", () => {
  it("学習者のコードの <script> を文字として出し、タグにしない", () => {
    const html = renderToStaticMarkup(<CodeShown html="<p>hi</p>" css="" js="<script>alert(1)</script>" />);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("空の欄は出さない", () => {
    const html = renderToStaticMarkup(<CodeShown html="<p>hi</p>" css="  " js="" />);
    expect(html).toContain("HTML");
    expect(html).not.toContain("CSS");
    expect(html).not.toContain("JS");
  });

  it("</textarea><b>x</b> も文字としてそのまま出す", () => {
    const html = renderToStaticMarkup(<CodeShown html="</textarea><b>x</b>" css="" js="" />);
    expect(html).toContain("&lt;/textarea&gt;&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>");
  });
});
