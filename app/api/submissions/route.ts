import { NextRequest, NextResponse } from "next/server";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";
import type { WordTuple } from "@/lib/embeddings/types";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "@/lib/scoring";
import { loadPrecomputedSolution } from "@/lib/supabase/puzzles-repo";
import { getCurrentUserId } from "@/lib/supabase/server";
import {
  getPuzzleStats,
  getRecentSubmissions,
  getUserBestScores,
  recordGameSubmission,
  type SubmissionRoundInput,
} from "@/lib/supabase/submissions-repo";

function isStringTriple(value: unknown): value is WordTuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "string")
  );
}

/**
 * GET /api/submissions
 * - Returns the signed-in user's (or ?anonSessionId=...) recent game submissions.
 * - Optional ?puzzleId=daily-001 also includes aggregate puzzle stats.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const userId = await getCurrentUserId();
  const anonSessionId = params.get("anonSessionId");
  const puzzleId = params.get("puzzleId");
  const limitParam = Number(params.get("limit") ?? "30");

  const [submissions, bestScores, stats] = await Promise.all([
    getRecentSubmissions({
      userId,
      anonSessionId: userId ? null : anonSessionId,
      limit: Number.isFinite(limitParam) ? limitParam : 30,
    }),
    userId ? getUserBestScores(userId) : Promise.resolve({}),
    puzzleId ? getPuzzleStats(puzzleId) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    authenticated: Boolean(userId),
    submissions,
    bestScores,
    ...(stats ? { stats } : {}),
  });
}

interface SubmissionPostBody {
  model?: unknown;
  attemptId?: unknown;
  puzzleId?: unknown;
  dayNumber?: unknown;
  anonSessionId?: unknown;
  scoringConfig?: Partial<ScoringConfig>;
  rounds?: Array<{
    roundNumber?: number;
    prompts?: unknown;
    guesses?: unknown;
  }>;
}

/**
 * POST /api/submissions
 * Re-validates and re-scores a completed 3-round game server-side, then stores
 * it in Supabase `public.game_submissions`.
 */
export async function POST(request: NextRequest) {
  let body: SubmissionPostBody;
  try {
    body = (await request.json()) as SubmissionPostBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.rounds) || body.rounds.length !== 3) {
    return NextResponse.json(
      { error: "A completed game must include exactly 3 rounds." },
      { status: 400 }
    );
  }

  const parsedRounds: SubmissionRoundInput[] = [];
  for (let i = 0; i < 3; i++) {
    const r = body.rounds[i];
    if (!isStringTriple(r?.prompts) || !isStringTriple(r?.guesses)) {
      return NextResponse.json(
        { error: `Round ${i + 1} must include 3 prompts and 3 guesses.` },
        { status: 400 }
      );
    }
    parsedRounds.push({
      roundNumber: (i + 1) as 1 | 2 | 3,
      prompts: r.prompts,
      guesses: r.guesses,
    });
  }

  const store = getEmbeddingStore(parseModelId(body.model));
  const modelId = store.getMetadata().id;
  const mergedConfig: ScoringConfig = {
    ...DEFAULT_SCORING_CONFIG,
    ...(body.scoringConfig ?? {}),
    roundMultipliers:
      body.scoringConfig?.roundMultipliers ??
      DEFAULT_SCORING_CONFIG.roundMultipliers,
  };

  const attemptId =
    typeof body.attemptId === "string" ? body.attemptId : undefined;
  const puzzleId = typeof body.puzzleId === "string" ? body.puzzleId : undefined;
  const dayNumber =
    typeof body.dayNumber === "number" && Number.isFinite(body.dayNumber)
      ? Math.floor(body.dayNumber)
      : undefined;
  const anonSessionId =
    typeof body.anonSessionId === "string" ? body.anonSessionId : undefined;

  const bestLine = await loadPrecomputedSolution({
    puzzleId,
    prompts: parsedRounds[0].prompts,
    modelId,
    config: mergedConfig,
  });

  const saved = await recordGameSubmission({
    store,
    modelId,
    attemptId,
    puzzleId: puzzleId ?? bestLine?.puzzleId,
    dayNumber: dayNumber ?? bestLine?.dayNumber,
    anonSessionId,
    rounds: parsedRounds as [
      SubmissionRoundInput,
      SubmissionRoundInput,
      SubmissionRoundInput,
    ],
    scoringConfig: mergedConfig,
    bestPossibleScore: bestLine?.totalScore ?? null,
  });

  return NextResponse.json({
    ok: true,
    ...saved,
  });
}
