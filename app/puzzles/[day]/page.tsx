import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TuppleGame } from "@/components/TuppleGame";
import { getDailyDayNumber } from "@/lib/embeddings/store";
import { pageMetadata } from "@/lib/site";

function puzzleNumber(day: string) {
  const number = Number(day);
  if (!Number.isInteger(number) || number < 1 || number > getDailyDayNumber()) {
    notFound();
  }
  return number;
}

export async function generateMetadata({ params }: PageProps<"/puzzles/[day]">) {
  const number = puzzleNumber((await params).day);
  return pageMetadata(
    `/puzzles/${number}`,
    `Tupple Puzzle #${number} – Daily Word Association Game`,
    `Can you beat your friends at Tupple #${number}? Connect three clues with three different words. Each round starts with your last three guesses.`,
  );
}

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
        const dayNumber = puzzleNumber(day);
        return <TuppleGame key={dayNumber} day={dayNumber} />;
      })}
    </Suspense>
  );
}
