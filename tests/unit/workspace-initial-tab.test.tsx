import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/assignments/[id]/actions", () => ({ saveDraft: vi.fn() }));

import { Workspace } from "@/app/assignments/[id]/workspace";

const files = { html: "<p>h</p>", css: "p{}", js: "x" };

function render(initialTab: "html" | "css" | "js") {
  return renderToStaticMarkup(
    <Workspace
      assignmentId="a"
      reflectionPrompt="r"
      initialFiles={files}
      initialReflection=""
      initialSavedAt={null}
      initialTab={initialTab}
    />,
  );
}

function selected(html: string): string[] {
  return [...html.matchAll(/id="tab-(\w+)"[^>]*aria-selected="(true|false)"|aria-selected="(true|false)"[^>]*id="tab-(\w+)"/g)]
    .filter((m) => (m[2] ?? m[3]) === "true")
    .map((m) => m[1] ?? m[4]);
}

describe("Workspace initialTab", () => {
  it("opens the CSS tab first when initialTab is css", () => {
    const html = render("css");
    expect(selected(html)).toEqual(["css"]);
    // the other panels stay hidden but mounted
    expect(html.match(/role="tabpanel"[^>]*hidden/g)?.length ?? 0).toBe(2);
  });

  it("opens the matching tab for html and js", () => {
    expect(selected(render("html"))).toEqual(["html"]);
    expect(selected(render("js"))).toEqual(["js"]);
  });
});
