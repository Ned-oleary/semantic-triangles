import { Suspense } from "react";
import { SemanticTrianglesGame } from "@/components/SemanticTrianglesGame";

// One earlier puzzle, by its number. The number is only known when someone asks
// for the page, so it's read inside Suspense and the shell stays static.
export default function PuzzlePage({
  params,
}: {
  params: Promise<{ day: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="atlas-status" role="status" aria-label="Loading puzzle">
          <span />
        </main>
      }
    >
      {params.then(({ day }) => (
        <SemanticTrianglesGame day={Number(day)} />
      ))}
    </Suspense>
  );
}
