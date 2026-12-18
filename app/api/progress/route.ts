import { NextRequest, NextResponse } from "next/server";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";
import type { WordTuple } from "@/lib/embeddings/types";
import { loadDailyPuzzleBank } from "@/lib/supabase/puzzles-repo";
import {
  deleteGameProgress,
  loadHydratedGameProgress,
  saveGameProgress,
  type ProgressRoundWords,
} from "@/lib/supabase/progress-repo";

function isStringTriple(value: unknown): value is WordTuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "string")
  );
}

/**
 * GET /api/progress?puzzleId=daily-030&anonSessionId=...
 * Hydrates in-progress or completed game state from Supabase Postgres.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const puzzleId = params.get("puzzleId")?.trim() ?? "";
  if (!puzzleId) {
    return NextResponse.json({ progress: null });
  }

  const store = getEmbeddingStore(parseModelId(params.get("model")));
  const bank = await loadDailyPuzzleBank(store);
  const puzzle = bank.find((p) => p.id === puzzleId);
  if (!puzzle) {
    return NextResponse.json({ progress: null });
  }

  const progress = await loadHydratedGameProgress({
    store,
    puzzleId,
    seedPrompts: puzzle.prompts,
    anonSessionId: params.get("anonSessionId") ?? undefined,
  });

  return NextResponse.json({ progress });
}

interface SaveProgressBody {
  model?: unknown;
  puzzleId?: unknown;
  anonSessionId?: unknown;
  attemptId?: unknown;
  status?: unknown;
  completedRounds?: Array<{
    roundNumber?: number;
    prompts?: unknown;
    guesses?: unknown;
  }>;
  currentGuesses?: unknown;
}

/**
 * PUT /api/progress
 * Saves word-level in-progress / review / complete game state to Supabase.
 */
export async function PUT(request: NextRequest) {
  let body: SaveProgressBody;
  try {
    body = (await request.json()) as SaveProgressBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const puzzleId = typeof body.puzzleId === "string" ? body.puzzleId.trim() : "";
  if (!puzzleId) {
    return NextResponse.json({ error: "puzzleId is required." }, { status: 400 });
  }

  const store = getEmbeddingStore(parseModelId(body.model));
  const modelId = store.getMetadata().id;

  const completedRounds: ProgressRoundWords[] = [];
  if (Array.isArray(body.completedRounds)) {
    for (let i = 0; i < Math.min(3, body.completedRounds.length); i++) {
      const r = body.completedRounds[i];
      if (!isStringTriple(r?.prompts) || !isStringTriple(r?.guesses)) {
        return NextResponse.json(
          { error: `Invalid completed round at index ${i}.` },
          { status: 400 }
        );
      }
      completedRounds.push({
        roundNumber: (i + 1) as 1 | 2 | 3,
        prompts: r.prompts.map((w) => store.normalizeWord(w)) as WordTuple,
        guesses: r.guesses.map((w) => store.normalizeWord(w)) as WordTuple,
      });
    }
  }

  const currentGuesses = Array.isArray(body.currentGuesses)
    ? body.currentGuesses
        .filter((w): w is string => typeof w === "string")
        .map((w) => store.normalizeWord(w))
        .slice(0, 3)
    : [];

  const status =
    body.status === "complete" || body.status === "review"
      ? body.status
      : "in_progress";

  const persisted = await saveGameProgress({
    puzzleId,
    anonSessionId:
      typeof body.anonSessionId === "string" ? body.anonSessionId : undefined,
    modelId,
    attemptId: typeof body.attemptId === "string" ? body.attemptId : undefined,
    completedRounds,
    currentGuesses,
    status,
  });

  return NextResponse.json({ ok: true, persisted });
}

/**
 * DELETE /api/progress?puzzleId=daily-030&anonSessionId=...
 * Clears saved progress when a player explicitly starts a replay after finishing.
 */
export async function DELETE(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const puzzleId = params.get("puzzleId")?.trim() ?? "";
  if (!puzzleId) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  await deleteGameProgress({
    puzzleId,
    anonSessionId: params.get("anonSessionId") ?? undefined,
  });

  return NextResponse.json({ ok: true });
}
