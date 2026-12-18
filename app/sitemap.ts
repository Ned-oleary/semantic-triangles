import type { MetadataRoute } from "next";
import { connection } from "next/server";
import dailyPuzzles from "@/lib/embeddings/daily-puzzles.json";
import { getDailyDayNumber } from "@/lib/embeddings/store";
import { siteOrigin } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const origin = await siteOrigin();
  const today = getDailyDayNumber();
  // The archive lists one cycle of the puzzle bank, with today's game at /.
  const earlier = Math.min(today - 1, dailyPuzzles.count - 1);
  return [
    { url: `${origin}/` },
    { url: `${origin}/puzzles` },
    ...Array.from({ length: earlier }, (_, i) => ({
      url: `${origin}/puzzles/${today - 1 - i}`,
    })),
  ];
}
