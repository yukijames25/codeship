import { describe, expect, it } from "vitest";
import { nextLinkFor } from "@/lib/course";

describe("nextLinkFor", () => {
  it("links to the next lesson", () => {
    expect(nextLinkFor({ kind: "lesson", id: "x", title: "X" })).toEqual({
      href: "/lessons/x",
      label: "次へ: 解説『X』",
    });
  });
  it("links to the next assignment", () => {
    expect(nextLinkFor({ kind: "assignment", id: "y", title: "Y" })).toEqual({
      href: "/assignments/y",
      label: "次へ: 課題『Y』",
    });
  });
  it("falls back to the assignment list", () => {
    expect(nextLinkFor(null)).toEqual({ href: "/assignments", label: "課題一覧へ" });
  });
});
