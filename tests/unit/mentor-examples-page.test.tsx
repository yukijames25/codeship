import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Profile } from "@/lib/auth";

// メンター専用の作例のページ（/mentor/examples/shift）。役割を確かめてから、答えのアプリを読む。
vi.mock("server-only", () => ({}));

const requireMentor = vi.fn();
vi.mock("@/lib/auth", () => ({ requireMentor }));

// 公開を止めるボタンが読むサーバーの処理（server-only）は、ここでは動かさない
vi.mock("@/app/mentor/learners/[id]/actions", () => ({ unpublishLearnerProject: vi.fn() }));

const loadTemplateDir = vi.fn();
vi.mock("@/lib/project/templates", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/project/templates")>();
  loadTemplateDir.mockImplementation(real.loadTemplateDir);
  return { ...real, loadTemplateDir };
});

const useSandboxStorage = vi.fn(() => ({ hasSaved: false, read: () => ({}), write: () => {}, clear: () => {} }));
vi.mock("@/lib/use-sandbox-storage", () => ({ useSandboxStorage }));

const { default: MentorShiftExamplePage } = await import("@/app/mentor/examples/shift/page");
const { Nav } = await import("@/app/_components/nav");

const profile = (role: Profile["role"]): Profile => ({
  id: "u1",
  displayName: "テスト",
  role,
  purpose: "other",
  startDate: null,
  targetEndDate: null,
  phase: "development",
});

beforeEach(() => {
  requireMentor.mockReset();
  loadTemplateDir.mockClear();
  useSandboxStorage.mockClear();
});

describe("作例のページ（/mentor/examples/shift）", () => {
  test("学習者: requireMentor が 404 で止めると、ページは投げ、答えのファイルを読まない", async () => {
    requireMentor.mockRejectedValueOnce(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(MentorShiftExamplePage()).rejects.toThrow("404");
    expect(loadTemplateDir).not.toHaveBeenCalled();
  });

  test("メンター: 見出し・注意・答えのファイルの名前が出る。中身は文字のまま", async () => {
    requireMentor.mockResolvedValueOnce({ userId: "m1", profile: profile("mentor") });
    const html = renderToStaticMarkup(await MentorShiftExamplePage());
    expect(requireMentor).toHaveBeenCalledTimes(1);
    expect(loadTemplateDir).toHaveBeenCalledTimes(1);
    expect(String(loadTemplateDir.mock.calls[0][0])).toMatch(/templates[/\\]shift-app-answer$/);
    expect(html).toContain("作例: シフト管理（答え）");
    expect(html).toContain("学習者には見せません。画面の写真やコードを学習者に送らないでください");
    for (const name of ["index.html", "app.js", "lib/store.js"]) expect(html).toContain(`>${name}</summary>`);
    // HTML として描かない（index.html の中身は文字にして出す）
    expect(html).toContain("&lt;!doctype html&gt;");
    expect(html).not.toContain("<html lang=");
    // プレビューの実行ボタンがある
    expect(html).toContain("実行");
  });

  test("プレビューの保存は、メンター自身のプロジェクトと別のキー（answer:shift）", async () => {
    requireMentor.mockResolvedValueOnce({ userId: "m1", profile: profile("mentor") });
    renderToStaticMarkup(await MentorShiftExamplePage());
    expect(useSandboxStorage).toHaveBeenCalledWith("m1", "answer:shift");
    expect(useSandboxStorage).not.toHaveBeenCalledWith("m1", "project:1");
  });
});

describe("ナビの「作例」", () => {
  test("メンターにだけ出る", () => {
    const mentor = renderToStaticMarkup(<Nav profile={profile("mentor")} />);
    expect(mentor).toContain('href="/mentor/examples/shift"');
    expect(mentor).toContain("作例");
    const learner = renderToStaticMarkup(<Nav profile={profile("learner")} />);
    expect(learner).not.toContain("/mentor/examples");
    expect(learner).not.toContain("作例");
  });
});
