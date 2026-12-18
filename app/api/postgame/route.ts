import { NextRequest, NextResponse } from "next/server";
import type {
  OptimalRoundPlay,
  ThreeRoundSolution,
} from "@/lib/embeddings/solver";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";
import type { WordTuple } from "@/lib/embeddings/types";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "@/lib/scoring";
import { loadPrecomputedSolution } from "@/lib/supabase/puzzles-repo";
import {
  recordGameSubmission,
  type SubmissionRoundInput,
} from "@/lib/supabase/submissions-repo";

interface PostgameRoundInput {
  roundNumber?: number;
  prompts?: unknown;
  guesses?: unknown;
}

interface PostgameRequestBody {
  model?: unknown;
  attemptId?: unknown;
  puzzleId?: unknown;
  dayNumber?: unknown;
  anonSessionId?: unknown;
  persist?: boolean;
  scoringConfig?: Partial<ScoringConfig>;
  rounds?: PostgameRoundInput[];
}

export interface PostgameRoundOptimal {
  roundNumber: 1 | 2 | 3;
  bestFromYourBoard: OptimalRoundPlay | null;
}

export interface PostgameAnalysisResponse {
  modelId: string;
  /** Precomputed 9-guess, 3-round beam-search ceiling for this seed triad (when available). */
  bestGameLine: ThreeRoundSolution | null;
  /** Exact unconstrained single-round optimum from each actual base triangle the player faced. */
  bestFromYourBoards: PostgameRoundOptimal[];
  /** Present when the completed 3-round game was persisted to Supabase Postgres. */
  submissionId?: string;
}

function isStringTriple(value: unknown): value is WordTuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "string")
  );
}

export async function POST(request: NextRequest) {
  let body: PostgameRequestBody;
  try {
    body = (await request.json()) as PostgameRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.rounds) || body.rounds.length === 0 || body.rounds.length > 3) {
    return NextResponse.json(
      { error: "rounds must be an array of 1 to 3 round objects." },
      { status: 400 }
    );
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
  const firstPrompts = isStringTriple(body.rounds[0]?.prompts)
    ? body.rounds[0].prompts
    : undefined;

  const bestGameLine = await loadPrecomputedSolution({
    puzzleId,
    prompts: firstPrompts,
    modelId,
    config: mergedConfig,
  });

  // Compute exact "best from your board" for each round, faithfully accumulating
  // prior used words/roots from earlier rounds.
  const priorUsed: string[] = [];
  const bestFromYourBoards: PostgameRoundOptimal[] = [];
  const completedSubmissionRounds: SubmissionRoundInput[] = [];

  for (let i = 0; i < body.rounds.length; i++) {
    const r = body.rounds[i];
    if (!isStringTriple(r.prompts)) {
      return NextResponse.json(
        { error: `Round ${i + 1} prompts must be an array of 3 strings.` },
        { status: 400 }
      );
    }
    const roundNumber = (
      r.roundNumber === 1 || r.roundNumber === 2 || r.roundNumber === 3
        ? r.roundNumber
        : i + 1
    ) as 1 | 2 | 3;

    const best =
      store.solveOptimalRound?.(
        r.prompts,
        priorUsed,
        mergedConfig,
        roundNumber
      ) ?? null;

    bestFromYourBoards.push({
      roundNumber,
      bestFromYourBoard: best,
    });

    // Lock this round's prompts (and guesses if provided) for subsequent rounds
    priorUsed.push(...r.prompts);
    if (isStringTriple(r.guesses)) {
      priorUsed.push(...r.guesses);
      completedSubmissionRounds.push({
        roundNumber,
        prompts: r.prompts,
        guesses: r.guesses,
      });
    }
  }

  let submissionId: string | undefined;
  if (body.persist !== false && completedSubmissionRounds.length === 3) {
    const saved = await recordGameSubmission({
      store,
      modelId,
      attemptId,
      puzzleId: puzzleId ?? bestGameLine?.puzzleId,
      dayNumber: dayNumber ?? bestGameLine?.dayNumber,
      anonSessionId,
      rounds: completedSubmissionRounds as [
        SubmissionRoundInput,
        SubmissionRoundInput,
        SubmissionRoundInput,
      ],
      scoringConfig: mergedConfig,
      bestPossibleScore: bestGameLine?.totalScore ?? null,
    });
    submissionId = saved.submissionId;
  }

  const response: PostgameAnalysisResponse = {
    modelId,
    bestGameLine,
    bestFromYourBoards,
    ...(submissionId ? { submissionId } : {}),
  };

  return NextResponse.json(response);
}
