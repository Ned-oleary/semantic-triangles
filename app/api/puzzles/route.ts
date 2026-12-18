import { NextRequest, NextResponse } from "next/server";
import {
  getAvailableEmbeddingModels,
  getDailyDayNumber,
  getEmbeddingStore,
  parseModelId,
} from "@/lib/embeddings/store";
import type { EmbeddingStore, PuzzleDefinition } from "@/lib/embeddings/types";
import { computeTriangleMetrics, type TriangleMetrics } from "@/lib/geometry";
import {
  loadCuratedPuzzles,
  loadDailyPuzzle,
  loadDailyPuzzleBank,
  loadRandomPuzzle,
} from "@/lib/supabase/puzzles-repo";

export interface EnrichedPuzzle extends PuzzleDefinition {
  baseTriangle: TriangleMetrics;
}

function enrichPuzzle(
  store: EmbeddingStore,
  puzzle: PuzzleDefinition
): EnrichedPuzzle {
  const vectors = puzzle.prompts.map((w) => {
    const v = store.getVector(w);
    if (!v) {
      throw new Error(`Puzzle "${puzzle.id}" references unknown word "${w}"`);
    }
    return v;
  }) as [number[], number[], number[]];

  return {
    ...puzzle,
    baseTriangle: { ...computeTriangleMetrics(puzzle.prompts, vectors), calibration: store.benchmarkBase(puzzle.prompts) },
  };
}

export async function GET(request: NextRequest) {
  const modelId = parseModelId(request.nextUrl.searchParams.get("model"));
  const store = getEmbeddingStore(modelId);
  const availableModels = getAvailableEmbeddingModels();
  const params = request.nextUrl.searchParams;
  const wantsRandom = params.get("random") === "1";
  const wantsDaily = params.get("daily") === "1";
  const dayParam = params.get("day");
  const totalDailyPuzzles = (await loadDailyPuzzleBank(store)).length;

  if (wantsRandom) {
    const exclude = (params.get("exclude") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const puzzle = enrichPuzzle(store, await loadRandomPuzzle(store, exclude));
    return NextResponse.json({
      puzzle,
      totalDailyPuzzles,
      lexicon: store.getMetadata(),
      availableModels,
    });
  }

  if (wantsDaily || dayParam !== null) {
    let parsedDay: number | undefined;
    if (dayParam !== null) {
      parsedDay = Number(dayParam);
      if (!Number.isInteger(parsedDay) || parsedDay < 1) {
        return NextResponse.json(
          { error: "day must be a positive integer." },
          { status: 400 }
        );
      }
      const todayDay = getDailyDayNumber();
      const allowFuture =
        process.env.NODE_ENV !== "production" &&
        params.get("allowFuture") === "1";
      if (!allowFuture && parsedDay > todayDay) {
        return NextResponse.json(
          { error: "That puzzle hasn’t come out yet." },
          { status: 404 }
        );
      }
    }
    // Share the day's permanent link even when the puzzle bank wraps or is filtered.
    const dayNumber = parsedDay ?? getDailyDayNumber();
    const puzzle = enrichPuzzle(store, await loadDailyPuzzle(store, dayNumber));
    return NextResponse.json({
      puzzle: { ...puzzle, dayNumber },
      totalDailyPuzzles,
      lexicon: store.getMetadata(),
      availableModels,
    });
  }

  const puzzles = (await loadCuratedPuzzles(store)).map((p) =>
    enrichPuzzle(store, p)
  );
  const dailyPuzzle = puzzles[0];
  return NextResponse.json({
    puzzles,
    dailyPuzzle,
    totalDailyPuzzles,
    lexicon: store.getMetadata(),
    availableModels,
  });
}
