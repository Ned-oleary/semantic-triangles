import type { Metadata } from "next";
import { headers } from "next/headers";

export const description =
  "Play Tupple, a daily word association game. Find three different words that connect all three prompts. Your guesses become the next round’s clues.";

export const shareImage = {
  url: "/tupple.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "Tupple — The daily word association game, framed by blue triangles.",
};

export async function siteOrigin() {
  // Pin one canonical domain when the game is served under multiple hosts.
  if (process.env.SITE_URL) return new URL(process.env.SITE_URL).origin;

  const request = await headers();
  const host = request.get("host") ?? "localhost:3000";
  const protocol = request.get("x-forwarded-proto") === "http" ? "http" : "https";
  return new URL(`${protocol}://${host}`).origin;
}

export function pageMetadata(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Tupple",
      url: path,
      title,
      description,
      images: [shareImage],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [shareImage],
    },
  };
}
