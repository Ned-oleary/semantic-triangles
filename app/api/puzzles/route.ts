import { NextRequest, NextResponse } from "next/server";
import {
  getAvailableEmbeddingModels,
  getCuratedPuzzles,
  getEmbeddingStore,
  getRandomPuzzle,
  parseModelId,
} from "@/lib/embeddings/store";
import type { EmbeddingStore, PuzzleDefinition } from "@/lib/embeddings/types";
import { computeTriangleMetrics, type TriangleMetrics } from "@/lib/geometry";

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
  const wantsRandom = request.nextUrl.searchParams.get("random") === "1";

  if (wantsRandom) {
    const puzzle = enrichPuzzle(store, getRandomPuzzle(store));
    return NextResponse.json({
      puzzle,
      lexicon: store.getMetadata(),
      availableModels,
    });
  }

  const puzzles = getCuratedPuzzles().map((p) => enrichPuzzle(store, p));
  return NextResponse.json({
    puzzles,
    lexicon: store.getMetadata(),
    availableModels,
  });
}
