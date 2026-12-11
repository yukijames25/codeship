import { expect, test } from "vitest";
import { stripMarkers } from "@/lib/ai/markers";

test("一覧の印をすべて消し、消してできた印も消す", () => {
  const m = ["<<<A>>>", "<<<B>>>"];
  expect(stripMarkers("x<<<A>>>y", m)).toBe("xy");
  expect(stripMarkers("<<<<<<A>>>A>>>", m)).toBe("");
  expect(stripMarkers("a<<<A>>>b<<<B>>>c", m)).toBe("abc");
  expect(stripMarkers("<<<C>>>", m)).toBe("<<<C>>>");
});

test("印の一覧が空なら、そのまま返す", () => {
  expect(stripMarkers("<<<A>>>", [])).toBe("<<<A>>>");
});
