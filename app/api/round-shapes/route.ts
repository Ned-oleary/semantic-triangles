import { NextRequest, NextResponse } from "next/server";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";
import type { WordTuple } from "@/lib/embeddings/types";
import { evaluateRoundGeometry, type RoundGeometry } from "@/lib/geometry";

export interface RoundShapesResponse {
  /** One per round asked for, in order. `null` when a word isn't known. */
  shapes: (RoundGeometry | null)[];
}

const MAX_ROUNDS = 6;

function triple(value: unknown): WordTuple | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  if (!value.every((item) => typeof item === "string")) return null;
  return value.map((item: string) => item.trim().toLowerCase()) as WordTuple;
}

/**
 * The geometry of rounds nobody played, so the finished screen can draw the
 * best possible game the same way it draws the player's. Unlike /api/evaluate
 * this checks no rules and writes nothing to the playtest log.
 */
export async function POST(request: NextRequest) {
  let body: { model?: unknown; rounds?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!Array.isArray(body.rounds) || body.rounds.length > MAX_ROUNDS) {
    return NextResponse.json(
      { error: `rounds must be an array of at most ${MAX_ROUNDS} rounds.` },
      { status: 400 },
    );
  }

  const store = getEmbeddingStore(parseModelId(body.model));
  const shapes = body.rounds.map((round: { prompts?: unknown; guesses?: unknown }) => {
    const prompts = triple(round?.prompts);
    const guesses = triple(round?.guesses);
    if (!prompts || !guesses) return null;
    const promptVectors = prompts.map((word) => store.getVector(word));
    const guessVectors = guesses.map((word) => store.getVector(word));
    if ([...promptVectors, ...guessVectors].some((vector) => vector === null)) return null;

    const geometry = evaluateRoundGeometry(
      prompts,
      promptVectors as [number[], number[], number[]],
      guesses,
      guessVectors as [number[], number[], number[]],
    );
    for (const pyramid of geometry.pyramids) {
      pyramid.benchmark = store.benchmarkPyramid(prompts, pyramid);
    }
    geometry.guessBenchmark = store.benchmarkGuessTriangle(
      prompts,
      geometry.baseTriangle,
      geometry.guessTriangle,
    );
    return geometry;
  });

  return NextResponse.json({ shapes } satisfies RoundShapesResponse);
}
