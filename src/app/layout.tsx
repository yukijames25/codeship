import type { Metadata, Viewport } from "next";
import { BIZ_UDPGothic, IBM_Plex_Mono } from "next/font/google";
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

// 書体は next/font でビルドのときに取り込み、このサイトから配る（Google への通信は起きない・無料）。
// 本文: BIZ UDPゴシック（教材向けのユニバーサルデザイン書体。0 と O、1 と l など紛らわしい字を見分けやすい）。
//   日本語は文字の範囲ごとに分かれたファイルで、ページで使う文字の分だけ読み込まれる。先読みはラテン文字の分だけ。
// コード: IBM Plex Mono（ラテン文字だけ。コードの中の日本語は本文の書体で出る）。
const ud = BIZ_UDPGothic({
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-ud",
});

const code = IBM_Plex_Mono({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-code",
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={`${ud.variable} ${code.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-surface text-fg">{children}</body>
    </html>
  );
}
