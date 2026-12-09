import type { NextRequest } from "next/server";
import { loadPublishedFile } from "@/lib/project/public";
import {
  isPublicAppHost,
  parsePublicPath,
  PUBLIC_PAGE_HEADERS,
  publicNotFoundResponse,
} from "@/lib/project/public-host";

/**
 * 公開ページ: 公開した版のファイルを、そのままのパスで返す（`/p/<公開ID>/index.html` など）。
 * 公開ホスト（PUBLIC_APP_HOST）のときだけ。Cookie は読まず、付けない。
 *
 * params はデコード済み（`%2F` が `/` になる）なので使わず、生のパスを見る。
 * Route Handler に届く URL は末尾の `/` が外れている（`/p/<id>/` も `/p/<id>` に見える）ので、
 * `/p/<id>` → `/p/<id>/` の 308 は proxy.ts で返し、ここでは `/p/<id>` を index.html として扱う。
 */
export async function GET(request: NextRequest): Promise<Response> {
  if (!isPublicAppHost(request.headers.get("host"))) return publicNotFoundResponse();

  const parsed = parsePublicPath(request.nextUrl.pathname);
  if (!parsed) return publicNotFoundResponse();
  const file = await loadPublishedFile(parsed.publicId, parsed.kind === "file" ? parsed.path : "");
  if (!file) return publicNotFoundResponse();

  return new Response(file.body, {
    status: 200,
    headers: { ...PUBLIC_PAGE_HEADERS, "Content-Type": file.contentType },
  });
}
