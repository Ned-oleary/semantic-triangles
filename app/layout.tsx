import type { Metadata } from "next";
import "@fontsource-variable/dm-sans/standard.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Semantic Triangles",
  description: "Semantic Triangles — a word association game",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="antialiased">
      <body>{children}</body>
    </html>
  );
}
