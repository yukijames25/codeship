import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "codeship",
  description: "Web 制作の学習支援アプリ",
};

// いつも暗い配色（Dracula）で表示する。OS がライトモードでも配色を変えない。
// Next の型は "only dark" を受け付けないので、meta は "dark" にして、
// globals.css の :root で color-scheme: only dark に固定している。
export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#282a36",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-surface text-fg">{children}</body>
    </html>
  );
}
