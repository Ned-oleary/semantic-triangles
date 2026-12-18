import { getScoringKey } from "../embeddings/solver";
import { validateRoundSubmission } from "../embeddings/store";
import type {
  EmbeddingModelId,
  EmbeddingStore,
  WordTuple,
  WordValidationIssue,
} from "../embeddings/types";
import {
  evaluateRoundGeometry,
  type PyramidMetrics,
} from "../geometry";
import {
  DEFAULT_SCORING_CONFIG,
  scoreRound,
  type ScoringConfig,
} from "../scoring";
import { getCurrentUserId, getSupabaseAdmin } from "./server";

export interface SubmissionRoundInput {
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
}

export interface StoredSubmissionSummary {
  id: string;
  puzzleId: string | null;
  dayNumber: number | null;
  totalScore: number;
  roundScores: [number, number, number];
  bestPossibleScore: number | null;
  seedPrompts: WordTuple;
  createdAt: string;
}

export interface PuzzleStats {
  puzzleId: string;
  plays: number;
  avgScore: number;
  medianScore: number;
  maxScore: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sameWordSet(a: WordTuple, b: WordTuple): boolean {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa[0] === sb[0] && sa[1] === sb[1] && sa[2] === sb[2];
}

/**
 * Re-validates and re-scores a completed 3-round game server-side, then writes
 * it idempotently to Supabase `public.game_submissions`. No-op if Supabase admin
 * is not configured yet.
 */
export async function recordGameSubmission(params: {
  store: EmbeddingStore;
  modelId: EmbeddingModelId;
  attemptId?: string;
  puzzleId?: string;
  dayNumber?: number;
  anonSessionId?: string;
  rounds: [SubmissionRoundInput, SubmissionRoundInput, SubmissionRoundInput];
  scoringConfig?: ScoringConfig;
  bestPossibleScore?: number | null;
}): Promise<{ persisted: boolean; submissionId?: string; totalScore?: number }> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { persisted: false };
  }

  const config = params.scoringConfig ?? DEFAULT_SCORING_CONFIG;
  const priorUsed: string[] = [];
  const roundScores: number[] = [];
  const roundSnapshots: Array<{
    roundNumber: 1 | 2 | 3;
    prompts: WordTuple;
    guesses: WordTuple;
    score: number;
    squishScore: number;
    dispersionScore: number;
    perPyramidSquish: [number, number, number];
    area: number;
  }> = [];

  for (let i = 0; i < 3; i++) {
    const r = params.rounds[i];
    const roundNumber = (i + 1) as 1 | 2 | 3;
    const validation = validateRoundSubmission(
      params.store,
      r.prompts,
      r.guesses,
      priorUsed
    );
    if (!validation.valid) {
      return { persisted: false };
    }

    // Verify round chaining: Round N prompts must match Round N-1 guesses
    if (
      i > 0 &&
      !sameWordSet(validation.normalizedPrompts, roundSnapshots[i - 1].guesses)
    ) {
      return { persisted: false };
    }

    const promptVectors = validation.normalizedPrompts.map((w) =>
      params.store.getVector(w)
    );
    const guessVectors = validation.normalizedGuesses.map((w) =>
      params.store.getVector(w)
    );
    if (
      promptVectors.some((v) => v === null) ||
      guessVectors.some((v) => v === null)
    ) {
      return { persisted: false };
    }

    const geometry = evaluateRoundGeometry(
      validation.normalizedPrompts,
      promptVectors as [number[], number[], number[]],
      validation.normalizedGuesses,
      guessVectors as [number[], number[], number[]]
    );
    for (const pyr of geometry.pyramids) {
      pyr.benchmark = params.store.benchmarkPyramid(
        validation.normalizedPrompts,
        pyr
      );
    }
    geometry.guessBenchmark = params.store.benchmarkGuessTriangle(
      validation.normalizedPrompts,
      geometry.baseTriangle,
      geometry.guessTriangle
    );

    const score = scoreRound(geometry, roundNumber, config);
    roundScores.push(score.totalScore);
    roundSnapshots.push({
      roundNumber,
      prompts: validation.normalizedPrompts,
      guesses: validation.normalizedGuesses,
      score: score.totalScore,
      squishScore: score.squishScore,
      dispersionScore: score.dispersionScore,
      perPyramidSquish: score.perPyramidSquish,
      area: Number(geometry.guessTriangle.area.toFixed(4)),
    });

    priorUsed.push(
      ...validation.normalizedPrompts,
      ...validation.normalizedGuesses
    );
  }

  const totalScore = roundScores[0] + roundScores[1] + roundScores[2];
  const userId = await getCurrentUserId();

  // Only set puzzle_id FK if the puzzle exists in `public.puzzles` (daily-NNN)
  const puzzleId =
    params.puzzleId && /^daily-\d+$/.test(params.puzzleId)
      ? params.puzzleId
      : null;

  const safeAttemptId =
    params.attemptId && UUID_RE.test(params.attemptId)
      ? params.attemptId
      : undefined;

  const row = {
    ...(safeAttemptId ? { id: safeAttemptId } : {}),
    puzzle_id: puzzleId,
    day_number: params.dayNumber ?? null,
    user_id: userId,
    anon_session_id: params.anonSessionId?.slice(0, 64) ?? null,
    model_id: params.modelId,
    scoring_key: getScoringKey(config),
    seed_prompts: roundSnapshots[0].prompts,
    total_score: totalScore,
    round_scores: roundScores,
    rounds: roundSnapshots,
    best_possible_score: params.bestPossibleScore ?? null,
  };

  try {
    const query = safeAttemptId
      ? admin
          .from("game_submissions")
          .upsert(row, { onConflict: "id", ignoreDuplicates: true })
      : admin.from("game_submissions").insert(row);

    const { data, error } = await query.select("id").maybeSingle();

    if (error) {
      console.error("[supabase] Failed to insert game_submission:", error.message);
      return { persisted: false };
    }

    return {
      persisted: true,
      submissionId: (data as { id?: string } | null)?.id ?? safeAttemptId,
      totalScore,
    };
  } catch (err) {
    console.error("[supabase] Unexpected error inserting game_submission:", err);
    return { persisted: false };
  }
}

/**
 * Best-effort async logging of an individual guess into `public.guess_events`.
 * Never throws or blocks gameplay.
 */
export function recordGuessEvent(params: {
  modelId: string;
  puzzleId?: string;
  anonSessionId?: string;
  slotIndex: number;
  prompts: WordTuple;
  guess: string;
  valid: boolean;
  issue?: WordValidationIssue;
  pyramid?: PyramidMetrics;
}): void {
  const admin = getSupabaseAdmin();
  if (!admin) return;

  void (async () => {
    try {
      const userId = await getCurrentUserId();
      await admin.from("guess_events").insert({
        puzzle_id: params.puzzleId ?? null,
        user_id: userId,
        anon_session_id: params.anonSessionId?.slice(0, 64) ?? null,
        model_id: params.modelId,
        slot_index: params.slotIndex,
        prompts: params.prompts,
        guess: params.guess,
        valid: params.valid,
        issue_code: params.issue?.code ?? null,
        closeness: params.pyramid?.benchmark
          ? Number(params.pyramid.benchmark.closeness.toFixed(4))
          : null,
        tier: params.pyramid?.benchmark?.tier ?? null,
        metrics: params.pyramid
          ? {
              meanDistanceToPrompts: Number(
                params.pyramid.meanDistanceToPrompts.toFixed(4)
              ),
              maxDistanceToPrompts: Number(
                params.pyramid.maxDistanceToPrompts.toFixed(4)
              ),
              distanceToCentroid: Number(
                params.pyramid.distanceToCentroid.toFixed(4)
              ),
              percentile: params.pyramid.benchmark?.percentile ?? null,
            }
          : null,
      });
    } catch {
      // Telemetry must never interrupt gameplay
    }
  })();
}

/**
 * Fetches recent submissions for a signed-in user (or anonymous browser session).
 */
export async function getRecentSubmissions(opts: {
  userId?: string | null;
  anonSessionId?: string | null;
  limit?: number;
}): Promise<StoredSubmissionSummary[]> {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  if (!opts.userId && !opts.anonSessionId) return [];

  const limit = Math.max(1, Math.min(100, opts.limit ?? 30));
  let query = admin
    .from("game_submissions")
    .select(
      "id, puzzle_id, day_number, total_score, round_scores, best_possible_score, seed_prompts, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (opts.userId) {
    query = query.eq("user_id", opts.userId);
  } else if (opts.anonSessionId) {
    query = query.eq("anon_session_id", opts.anonSessionId);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) return [];

  return data.map((row) => ({
    id: row.id as string,
    puzzleId: (row.puzzle_id as string | null) ?? null,
    dayNumber: (row.day_number as number | null) ?? null,
    totalScore: row.total_score as number,
    roundScores: row.round_scores as [number, number, number],
    bestPossibleScore: (row.best_possible_score as number | null) ?? null,
    seedPrompts: row.seed_prompts as WordTuple,
    createdAt: row.created_at as string,
  }));
}

export async function getPuzzleStats(
  puzzleId: string
): Promise<PuzzleStats | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data, error } = await admin
    .from("puzzle_stats")
    .select("puzzle_id, plays, avg_score, median_score, max_score")
    .eq("puzzle_id", puzzleId)
    .maybeSingle();

  if (error || !data) return null;
  return {
    puzzleId: data.puzzle_id as string,
    plays: Number(data.plays),
    avgScore: Number(data.avg_score),
    medianScore: Number(data.median_score),
    maxScore: Number(data.max_score),
  };
}

/**
 * Attaches prior anonymous browser submissions and guess events to the newly
 * signed-in user so players never lose games played before signing in.
 */
export async function claimAnonymousSubmissions(
  userId: string,
  anonSessionId: string
): Promise<number> {
  const admin = getSupabaseAdmin();
  if (!admin || !userId || !anonSessionId) return 0;

  const safeSession = anonSessionId.slice(0, 64);
  const { data, error } = await admin
    .from("game_submissions")
    .update({ user_id: userId })
    .eq("anon_session_id", safeSession)
    .is("user_id", null)
    .select("id");

  // Best-effort claim on guess telemetry too
  void admin
    .from("guess_events")
    .update({ user_id: userId })
    .eq("anon_session_id", safeSession)
    .is("user_id", null);

  if (error || !Array.isArray(data)) return 0;
  return data.length;
}

/**
 * Returns the highest saved score per puzzle_id for a signed-in user
 * (used to sync completed puzzles across devices).
 */
export async function getUserBestScores(
  userId: string
): Promise<Record<string, number>> {
  const admin = getSupabaseAdmin();
  if (!admin || !userId) return {};

  const { data, error } = await admin
    .from("game_submissions")
    .select("puzzle_id, total_score")
    .eq("user_id", userId)
    .not("puzzle_id", "is", null);

  if (error || !Array.isArray(data)) return {};
  const best: Record<string, number> = {};
  for (const row of data) {
    const id = row.puzzle_id as string | null;
    const score = Number(row.total_score);
    if (!id || !Number.isFinite(score)) continue;
    if (best[id] === undefined || score > best[id]) {
      best[id] = score;
    }
  }
  return best;
}
