import type { ProjectFiles } from "./files";

// 「部品を新しくする」: 始めている学習者のプロジェクトの lib/ を、ひな形の新しい lib/ に入れかえる。
// 入れかえるのは、ひな形にある lib/ のファイルだけ。app.js・index.html・style.css・config.js と、
// 学習者が自分で足した lib/ のファイルには触らない。

function templateLibPaths(template: ProjectFiles): string[] {
  return Object.keys(template).filter((path) => path.startsWith("lib/"));
}

/** ひな形の lib/ のどれかが files に無いか、中身がちがえば true */
export function libUpdateNeeded(files: ProjectFiles, template: ProjectFiles): boolean {
  return templateLibPaths(template).some(
    (path) => !Object.hasOwn(files, path) || files[path] !== template[path],
  );
}

/** files の写しに、ひな形の lib/ のファイルを上書きしたもの（何度当てても同じ） */
export function withTemplateLib(files: ProjectFiles, template: ProjectFiles): ProjectFiles {
  const next: ProjectFiles = { ...files };
  for (const path of templateLibPaths(template)) next[path] = template[path];
  return next;
}
