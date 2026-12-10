import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import ErrorPage from "@/app/error";

const reset = () => {};

describe("読み込みに失敗した画面（error.tsx）", () => {
  test("サーバーのエラーの番号（digest）があれば、メンターに伝える番号として小さく出す", () => {
    const error = Object.assign(new Error("An error occurred in the Server Components render."), {
      digest: "1234567890",
    });
    const html = renderToStaticMarkup(<ErrorPage error={error} reset={reset} />);
    expect(html).toContain("読み込みに失敗しました");
    expect(html).toContain("1234567890");
    expect(html).toContain("この番号をメンターに伝えてください");
  });

  test("番号が無いときは出さない（エラーの文も出さない）", () => {
    const html = renderToStaticMarkup(<ErrorPage error={new Error("secret detail")} reset={reset} />);
    expect(html).toContain("読み込みに失敗しました");
    expect(html).not.toContain("メンターに伝えて");
    expect(html).not.toContain("secret detail");
  });

  test("Error でない値が投げられても画面は出る", () => {
    const html = renderToStaticMarkup(<ErrorPage error={"oops"} reset={reset} />);
    expect(html).toContain("もう一度試す");
    expect(html).not.toContain("メンターに伝えて");
  });
});
