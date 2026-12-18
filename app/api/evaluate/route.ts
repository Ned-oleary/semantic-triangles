import { NextRequest, NextResponse } from "next/server";
import { logRoundEvent } from "@/lib/diagnostics/logger";
import { loadPrecomputedSolution } from "@/lib/supabase/puzzles-repo";
import {
  getEmbeddingStore,
  parseModelId,
  validateRoundSubmission,
} from "@/lib/embeddings/store";
import type { WordTuple } from "@/lib/embeddings/types";
import { evaluateRoundGeometry, SIMILAR_PAIR_DISTANCE } from "@/lib/geometry";
import {
  DEFAULT_SCORING_CONFIG,
  scoreRound,
  type ScoringConfig,
} from "@/lib/scoring";

interface EvaluateRequestBody {
  model?: unknown;
  puzzleId?: unknown;
  seedPrompts?: unknown;
  includeOptimal?: boolean;
  roundNumber?: number;
  prompts?: unknown;
  guesses?: unknown;
  priorUsedWords?: unknown;
  scoringConfig?: Partial<ScoringConfig>;
}

function isStringTriple(value: unknown): value is WordTuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "string")
  );
}

export async function POST(request: NextRequest) {
  let body: EvaluateRequestBody;
  try {
    body = (await request.json()) as EvaluateRequestBody;
  } catch {
    return NextResponse.json(
      { valid: false, error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const roundNumber = body.roundNumber;
  if (roundNumber !== 1 && roundNumber !== 2 && roundNumber !== 3) {
    return NextResponse.json(
      { valid: false, error: "roundNumber must be 1, 2, or 3." },
      { status: 400 }
    );
  }

  if (!isStringTriple(body.prompts) || !isStringTriple(body.guesses)) {
    return NextResponse.json(
      {
        valid: false,
        error: "Both prompts and guesses must be arrays of 3 strings.",
      },
      { status: 400 }
    );
  }

  const priorUsedWords = Array.isArray(body.priorUsedWords)
    ? body.priorUsedWords.filter((w): w is string => typeof w === "string")
    : [];

  const store = getEmbeddingStore(parseModelId(body.model));
  const modelId = store.getMetadata().id;
  const validation = validateRoundSubmission(
    store,
    body.prompts,
    body.guesses,
    priorUsedWords
  );

  // Also ensure all prompt words exist in the embedding store
  const promptVectors = validation.normalizedPrompts.map((w) =>
    store.getVector(w)
  );
  if (promptVectors.some((v) => v === null)) {
    return NextResponse.json(
      {
        valid: false,
        error: "One or more prompt words are not in the embedding store.",
      },
      { status: 400 }
    );
  }

  if (!validation.valid) {
    return NextResponse.json(
      {
        valid: false,
        issues: validation.issues,
      },
      { status: 400 }
    );
  }

  const guessVectors = validation.normalizedGuesses.map((w) =>
    store.getVector(w)
  ) as [number[], number[], number[]];

  const geometry = evaluateRoundGeometry(
    validation.normalizedPrompts,
    promptVectors as [number[], number[], number[]],
    validation.normalizedGuesses,
    guessVectors
  );

  for (const pyr of geometry.pyramids) {
    pyr.benchmark = store.benchmarkPyramid(validation.normalizedPrompts, pyr);
  }
  geometry.guessBenchmark = store.benchmarkGuessTriangle(
    validation.normalizedPrompts,
    geometry.baseTriangle,
    geometry.guessTriangle
  );

  // Name the two guesses that are most alike, when any two really are.
  const { edges, words } = geometry.guessTriangle;
  const from = edges.indexOf(Math.min(...edges));
  if (edges[from] < SIMILAR_PAIR_DISTANCE) {
    const to = (from + 1) % 3;
    geometry.similarPair = {
      from,
      to,
      sharedWord: store.sharedNeighbor?.(words[from], words[to]) ?? undefined,
    };
  }

  geometry.baseTriangle.calibration = store.benchmarkBase(validation.normalizedPrompts);
  if (roundNumber < 3) geometry.guessTriangle.calibration = store.benchmarkBase(validation.normalizedGuesses);

  const mergedConfig: ScoringConfig = {
    ...DEFAULT_SCORING_CONFIG,
    ...(body.scoringConfig ?? {}),
    roundMultipliers:
      body.scoringConfig?.roundMultipliers ??
      DEFAULT_SCORING_CONFIG.roundMultipliers,
  };

  const score = scoreRound(geometry, roundNumber, mergedConfig);

  logRoundEvent({
    model: modelId,
    roundNumber,
    prompts: validation.normalizedPrompts,
    guesses: validation.normalizedGuesses,
    scoringConfig: mergedConfig,
    geometry,
    score,
  });

  const bestFromYourBoard = body.includeOptimal
    ? store.solveOptimalRound?.(
        validation.normalizedPrompts,
        priorUsedWords,
        mergedConfig,
        roundNumber
      ) ?? null
    : undefined;

  const bestGameLine =
    roundNumber === 3 && body.includeOptimal
      ? await loadPrecomputedSolution({
          puzzleId:
            typeof body.puzzleId === "string" ? body.puzzleId : undefined,
          prompts: isStringTriple(body.seedPrompts)
            ? body.seedPrompts
            : undefined,
          modelId,
          config: mergedConfig,
        })
      : undefined;

  return NextResponse.json({
    valid: true,
    roundNumber,
    prompts: validation.normalizedPrompts,
    guesses: validation.normalizedGuesses,
    geometry,
    score,
    ...(bestFromYourBoard !== undefined ? { bestFromYourBoard } : {}),
    ...(bestGameLine !== undefined ? { bestGameLine } : {}),
  });
}
