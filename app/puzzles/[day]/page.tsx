import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TuppleGame } from "@/components/TuppleGame";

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
      {params.then(({ day }) => {
        const dayNumber = Number(day);
        if (!Number.isInteger(dayNumber) || dayNumber < 1) {
          notFound();
        }
        return <TuppleGame key={dayNumber} day={dayNumber} />;
      })}
    </Suspense>
  );
}
