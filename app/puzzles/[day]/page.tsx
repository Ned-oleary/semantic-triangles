import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TuppleGame } from "@/components/TuppleGame";
import { getDailyDayNumber, puzzleDate } from "@/lib/puzzle-calendar";
import { pageMetadata } from "@/lib/site";

async function puzzleNumber(day: string) {
  // Check the release date at request time, even when the route was prefetched.
  await io();
  const number = Number(day);
  if (!Number.isInteger(number) || number < 1 || number > getDailyDayNumber()) {
    notFound();
  }
  return number;
}

export async function generateMetadata({ params }: PageProps<"/puzzles/[day]">) {
  const { day } = await params;
  const number = await puzzleNumber(day);
  const date = puzzleDate(number).toLocaleDateString("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  });
  return pageMetadata(
    `/puzzles/${number}`,
    `Tupple Puzzle #${number} – ${date}`,
    `Play Tupple #${number}, the word association puzzle for ${date}. Connect three clues with three different words and set up your next round.`,
  );
}

// One earlier puzzle, by its number. The number is only known when someone asks
// for the page, so it's read inside Suspense and the shell stays static.
export default function PuzzlePage({ params }: PageProps<"/puzzles/[day]">) {
  return (
    <Suspense
      fallback={
        <main className="atlas-status" role="status" aria-label="Loading puzzle">
          <span />
        </main>
      }
    >
      {params.then(async ({ day }) => {
        const dayNumber = await puzzleNumber(day);
        return <TuppleGame key={dayNumber} day={dayNumber} />;
      })}
    </Suspense>
  );
}
