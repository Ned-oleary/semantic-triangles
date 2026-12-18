import type {
  EmbeddingModelId,
  EmbeddingStore,
  WordTuple,
} from "../embeddings/types";
import {
  evaluateRoundGeometry,
  evaluateSinglePyramid,
  SIMILAR_PAIR_DISTANCE,
  type PyramidMetrics,
  type RoundGeometry,
} from "../geometry";
import { getCurrentUserId, getSupabaseAdmin } from "./server";

export interface ProgressRoundWords {
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
}

export interface HydratedProgress {
  puzzleId: string;
  modelId: EmbeddingModelId;
  attemptId?: string;
  phase: "input" | "review" | "complete";
  completedRounds: Array<{
    roundNumber: 1 | 2 | 3;
    prompts: WordTuple;
    guesses: WordTuple;
    geometry: RoundGeometry;
  }>;
  roundPyramids: PyramidMetrics[];
  updatedAt: number;
}

interface DbProgressRow {
  owner_key: string;
  puzzle_id: string;
  user_id: string | null;
  anon_session_id: string | null;
  model_id: string;
  attempt_id: string | null;
  completed_rounds: ProgressRoundWords[];
  current_guesses: string[];
  status: "in_progress" | "review" | "complete";
  updated_at: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveOwnerKey(
  userId: string | null,
  anonSessionId?: string | null
): string | null {
  if (userId) return `user:${userId}`;
  const cleanAnon = anonSessionId?.trim().slice(0, 64);
  if (cleanAnon) return `anon:${cleanAnon}`;
  return null;
}

function hydrateRound(
  store: EmbeddingStore,
  roundNumber: 1 | 2 | 3,
  prompts: WordTuple,
  guesses: WordTuple
): RoundGeometry | null {
  const pVecs = prompts.map((w) => store.getVector(w));
  const gVecs = guesses.map((w) => store.getVector(w));
  if (pVecs.some((v) => !v) || gVecs.some((v) => !v)) return null;

  const geometry = evaluateRoundGeometry(
    prompts,
    pVecs as [number[], number[], number[]],
    guesses,
    gVecs as [number[], number[], number[]]
  );
  for (const pyr of geometry.pyramids) {
    pyr.benchmark = store.benchmarkPyramid(prompts, pyr);
  }
  geometry.guessBenchmark = store.benchmarkGuessTriangle(
    prompts,
    geometry.baseTriangle,
    geometry.guessTriangle
  );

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
  geometry.baseTriangle.calibration = store.benchmarkBase(prompts);
  if (roundNumber < 3) {
    geometry.guessTriangle.calibration = store.benchmarkBase(guesses);
  }
  return geometry;
}

export async function saveGameProgress(params: {
  puzzleId: string;
  anonSessionId?: string;
  modelId: EmbeddingModelId;
  attemptId?: string;
  completedRounds: ProgressRoundWords[];
  currentGuesses: string[];
  status: "in_progress" | "review" | "complete";
}): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin || !/^daily-\d+$/.test(params.puzzleId)) return false;

  const userId = await getCurrentUserId();
  const ownerKey = resolveOwnerKey(userId, params.anonSessionId);
  if (!ownerKey) return false;

  const safeAttemptId =
    params.attemptId && UUID_RE.test(params.attemptId)
      ? params.attemptId
      : null;

  const { error } = await admin.from("game_progress").upsert(
    {
      owner_key: ownerKey,
      puzzle_id: params.puzzleId,
      user_id: userId,
      anon_session_id: params.anonSessionId?.trim().slice(0, 64) ?? null,
      model_id: params.modelId,
      attempt_id: safeAttemptId,
      completed_rounds: params.completedRounds.slice(0, 3),
      current_guesses: params.currentGuesses.slice(0, 3),
      status: params.status,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_key,puzzle_id" }
  );

  return !error;
}

export async function deleteGameProgress(params: {
  puzzleId: string;
  anonSessionId?: string;
}): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin || !/^daily-\d+$/.test(params.puzzleId)) return false;

  const userId = await getCurrentUserId();
  const ownerKey = resolveOwnerKey(userId, params.anonSessionId);
  if (!ownerKey) return false;

  const { error } = await admin
    .from("game_progress")
    .delete()
    .eq("owner_key", ownerKey)
    .eq("puzzle_id", params.puzzleId);

  return !error;
}

export async function loadHydratedGameProgress(params: {
  store: EmbeddingStore;
  puzzleId: string;
  seedPrompts: WordTuple;
  anonSessionId?: string;
}): Promise<HydratedProgress | null> {
  const admin = getSupabaseAdmin();
  if (!admin || !/^daily-\d+$/.test(params.puzzleId)) return null;

  const userId = await getCurrentUserId();
  const keys: string[] = [];
  if (userId) keys.push(`user:${userId}`);
  const cleanAnon = params.anonSessionId?.trim().slice(0, 64);
  if (cleanAnon) keys.push(`anon:${cleanAnon}`);
  if (keys.length === 0) return null;

  const { data, error } = await admin
    .from("game_progress")
    .select(
      "owner_key, puzzle_id, user_id, anon_session_id, model_id, attempt_id, completed_rounds, current_guesses, status, updated_at"
    )
    .eq("puzzle_id", params.puzzleId)
    .in("owner_key", keys);

  if (error || !Array.isArray(data) || data.length === 0) return null;

  // Prefer the row with the most progress (or signed-in user row on tie)
  const rows = data as DbProgressRow[];
  rows.sort((a, b) => {
    const progA = (a.completed_rounds?.length ?? 0) * 3 + (a.current_guesses?.length ?? 0);
    const progB = (b.completed_rounds?.length ?? 0) * 3 + (b.current_guesses?.length ?? 0);
    if (progB !== progA) return progB - progA;
    if (a.owner_key.startsWith("user:") && !b.owner_key.startsWith("user:")) return -1;
    if (!a.owner_key.startsWith("user:") && b.owner_key.startsWith("user:")) return 1;
    return Date.parse(b.updated_at) - Date.parse(a.updated_at);
  });

  const row = rows[0];
  const rawCompleted = Array.isArray(row.completed_rounds)
    ? row.completed_rounds
    : [];
  const rawCurrent = Array.isArray(row.current_guesses)
    ? row.current_guesses
    : [];

  const completedRounds: HydratedProgress["completedRounds"] = [];
  for (let i = 0; i < Math.min(3, rawCompleted.length); i++) {
    const r = rawCompleted[i];
    const roundNumber = (i + 1) as 1 | 2 | 3;
    const geometry = hydrateRound(params.store, roundNumber, r.prompts, r.guesses);
    if (!geometry) return null;
    completedRounds.push({
      roundNumber,
      prompts: r.prompts,
      guesses: r.guesses,
      geometry,
    });
  }

  let roundPyramids: PyramidMetrics[] = [];
  let phase: "input" | "review" | "complete" =
    completedRounds.length === 3
      ? "complete"
      : row.status === "review" && completedRounds.length > 0 && rawCurrent.length === 0
        ? "review"
        : "input";

  if (completedRounds.length < 3 && rawCurrent.length > 0) {
    const activePrompts: WordTuple =
      completedRounds.length > 0
        ? completedRounds[completedRounds.length - 1].guesses
        : params.seedPrompts;

    // If all 3 guesses of the active round were already locked before reload, promote to completed round!
    if (rawCurrent.length >= 3) {
      const nextRoundNum = (completedRounds.length + 1) as 1 | 2 | 3;
      const guesses = rawCurrent.slice(0, 3) as WordTuple;
      const geometry = hydrateRound(params.store, nextRoundNum, activePrompts, guesses);
      if (geometry) {
        completedRounds.push({
          roundNumber: nextRoundNum,
          prompts: activePrompts,
          guesses,
          geometry,
        });
        phase = nextRoundNum === 3 ? "complete" : "review";
      }
    } else {
      const pVecs = activePrompts.map((w) => params.store.getVector(w));
      if (pVecs.every(Boolean)) {
        const hydrated: PyramidMetrics[] = [];
        for (let slot = 0; slot < rawCurrent.length; slot++) {
          const gw = rawCurrent[slot];
          const gv = params.store.getVector(gw);
          if (!gv) break;
          const single = evaluateSinglePyramid(
            activePrompts,
            pVecs as [number[], number[], number[]],
            gw,
            gv,
            slot
          );
          single.pyramid.benchmark = params.store.benchmarkPyramid(
            activePrompts,
            single.pyramid
          );
          hydrated.push(single.pyramid);
        }
        roundPyramids = hydrated;
        phase = "input";
      }
    }
  }

  if (completedRounds.length === 0 && roundPyramids.length === 0) {
    return null;
  }

  return {
    puzzleId: row.puzzle_id,
    modelId: (row.model_id as EmbeddingModelId) || "numberbatch",
    attemptId: row.attempt_id ?? undefined,
    phase,
    completedRounds,
    roundPyramids,
    updatedAt: Date.parse(row.updated_at) || Date.now(),
  };
}

/**
 * Migrates any in-progress / completed anonymous progress rows onto the newly
 * signed-in user's owner_key so they carry over across devices.
 */
export async function claimAnonymousProgress(
  userId: string,
  anonSessionId: string
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin || !userId || !anonSessionId) return;

  const anonKey = `anon:${anonSessionId.trim().slice(0, 64)}`;
  const userKey = `user:${userId}`;

  const [{ data: anonRows }, { data: userRows }] = await Promise.all([
    admin.from("game_progress").select("*").eq("owner_key", anonKey),
    admin.from("game_progress").select("*").eq("owner_key", userKey),
  ]);

  if (!Array.isArray(anonRows) || anonRows.length === 0) return;

  const existingByPuzzle = new Map<string, DbProgressRow>();
  if (Array.isArray(userRows)) {
    for (const r of userRows as DbProgressRow[]) {
      existingByPuzzle.set(r.puzzle_id, r);
    }
  }

  const toUpsert = [];
  for (const ar of anonRows as DbProgressRow[]) {
    const ur = existingByPuzzle.get(ar.puzzle_id);
    const anonProg =
      (ar.completed_rounds?.length ?? 0) * 3 + (ar.current_guesses?.length ?? 0);
    const userProg = ur
      ? (ur.completed_rounds?.length ?? 0) * 3 + (ur.current_guesses?.length ?? 0)
      : -1;
    if (anonProg > userProg) {
      toUpsert.push({
        owner_key: userKey,
        puzzle_id: ar.puzzle_id,
        user_id: userId,
        anon_session_id: ar.anon_session_id,
        model_id: ar.model_id,
        attempt_id: ar.attempt_id,
        completed_rounds: ar.completed_rounds,
        current_guesses: ar.current_guesses,
        status: ar.status,
        updated_at: ar.updated_at,
      });
    }
  }

  if (toUpsert.length > 0) {
    await admin
      .from("game_progress")
      .upsert(toUpsert, { onConflict: "owner_key,puzzle_id" });
  }
  await admin.from("game_progress").delete().eq("owner_key", anonKey);
}
