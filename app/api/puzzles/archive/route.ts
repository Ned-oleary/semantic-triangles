import { NextRequest, NextResponse } from "next/server";
import dailyPuzzles from "@/lib/embeddings/daily-puzzles.json";
import {
  getDailyDayNumber,
  getEmbeddingStore,
  parseModelId,
} from "@/lib/embeddings/store";
import type {
  EmbeddingStore,
  PuzzleDifficulty,
  WordTuple,
} from "@/lib/embeddings/types";
import { computeTriangleMetrics } from "@/lib/geometry";
import {
  loadDailyPuzzle,
  loadDailyPuzzleBank,
  loadPrecomputedSolution,
} from "@/lib/supabase/puzzles-repo";

export interface ArchivePuzzle {
  id: string;
  dayNumber: number;
  /** The day it came out, as YYYY-MM-DD. */
  date: string;
  difficulty: PuzzleDifficulty;
  prompts: WordTuple;
  /** The most points anyone can get on it, when that has been worked out. */
  best: number | null;
}

export interface PuzzleArchiveResponse {
  /** Side lengths of today's prompt triangle: [d(0,1), d(1,2), d(2,0)]. */
  today: ArchivePuzzle & { edges: [number, number, number] };
  /** Every puzzle before today's, newest first. */
  earlier: ArchivePuzzle[];
}

const DAY_MS = 86_400_000;
const EPOCH_MS = Date.parse(`${dailyPuzzles.epochDate}T00:00:00Z`);

async function describe(
  store: EmbeddingStore,
  dayNumber: number
): Promise<ArchivePuzzle> {
  const puzzle = await loadDailyPuzzle(store, dayNumber);
  const solution = await loadPrecomputedSolution({
    puzzleId: puzzle.id,
    prompts: puzzle.prompts,
    modelId: store.getMetadata().id,
  });
  return {
    id: puzzle.id,
    dayNumber,
    date: new Date(EPOCH_MS + (dayNumber - 1) * DAY_MS).toISOString().slice(0, 10),
    difficulty: puzzle.difficulty ?? "medium",
    prompts: puzzle.prompts,
    best: solution?.totalScore ?? null,
  };
}

/** Today's puzzle and the ones that came out before it, for the Puzzles page. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const store = getEmbeddingStore(parseModelId(params.get("model")));

  // Outside production, ?asOf=2027-01-10 shows the page as it will look on
  // that day, which is the only way to see a long list before launch.
  const asOf =
    process.env.NODE_ENV === "production" ? null : params.get("asOf");
  const asOfMs = asOf ? Date.parse(`${asOf}T00:00:00Z`) : NaN;
  const todayNumber = getDailyDayNumber(
    Number.isFinite(asOfMs) ? new Date(asOfMs) : new Date(),
  );

  const today = await describe(store, todayNumber);
  const vectors = today.prompts.map((word) => store.getVector(word));
  if (vectors.some((vector) => !vector)) {
    return NextResponse.json(
      { error: "Today's puzzle uses a word that isn't available." },
      { status: 500 },
    );
  }
  const { edges } = computeTriangleMetrics(
    today.prompts,
    vectors as [number[], number[], number[]],
  );

  // The bank repeats once it runs out, so only list one lap of it.
  const bankLength = (await loadDailyPuzzleBank(store)).length;
  const oldest = Math.max(1, todayNumber - bankLength + 1);
  const earlierDays: number[] = [];
  for (let day = todayNumber - 1; day >= oldest; day--) {
    earlierDays.push(day);
  }
  const earlier = await Promise.all(
    earlierDays.map((day) => describe(store, day))
  );

  const response: PuzzleArchiveResponse = { today: { ...today, edges }, earlier };
  return NextResponse.json(response);
}
