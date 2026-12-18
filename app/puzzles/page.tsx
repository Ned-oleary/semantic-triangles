import type { Metadata } from "next";
import { PuzzleList } from "@/components/PuzzleList";

export const metadata: Metadata = {
  title: "Puzzles | Semantic Triangles",
};

export default function PuzzlesPage() {
  return <PuzzleList />;
}
