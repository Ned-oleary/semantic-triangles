import { PuzzleList } from "@/components/PuzzleList";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/puzzles",
  "Daily Word Puzzle Archive | Tupple",
  "Play today’s Tupple or revisit an earlier word puzzle. Browse by date, see the three starting words, and try to beat your best score.",
);

export default function PuzzlesPage() {
  return <PuzzleList />;
}
