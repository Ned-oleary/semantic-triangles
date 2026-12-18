import {
  getPrecomputedSolution,
  getScoringKey,
  type OptimalRoundPlay,
  type ThreeRoundSolution,
} from "../embeddings/solver";
import {
  getDailyDayNumber,
  getDailyPuzzleBank,
} from "../embeddings/store";
import type {
  EmbeddingModelId,
  EmbeddingStore,
  PuzzleDefinition,
  PuzzleDifficulty,
  WordTuple,
} from "../embeddings/types";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "../scoring";
import { getSupabaseAdmin } from "./server";

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface DbPuzzleRow {
  id: string;
  day_number: number;
  publish_date: string;
  title: string;
  difficulty: string;
  prompts: string[];
  opt_r1: number | null;
  best_max_d: number | null;
  bridges: number | null;
}

interface DbSolutionRow {
  puzzle_id: string;
  model_id: string;
  scoring_key: string;
  total_score: number;
  exact_total_score: number;
  rounds: OptimalRoundPlay[];
}

interface RepoCache {
  puzzles?: { fetchedAt: number; rows: PuzzleDefinition[] };
  inflightPuzzles?: Promise<PuzzleDefinition[] | null>;
  solutions: Map<
    string,
    {
      fetchedAt: number;
      byId: Map<string, ThreeRoundSolution>;
      byPrompts: Map<string, ThreeRoundSolution>;
    }
  >;
  inflightSolutions: Map<
    string,
    Promise<{
      fetchedAt: number;
      byId: Map<string, ThreeRoundSolution>;
      byPrompts: Map<string, ThreeRoundSolution>;
    } | null>
  >;
}

const globalForRepo = globalThis as unknown as {
  __tuppleSupabaseRepoCache?: RepoCache;
};

function getCache(): RepoCache {
  if (!globalForRepo.__tuppleSupabaseRepoCache) {
    globalForRepo.__tuppleSupabaseRepoCache = {
      solutions: new Map(),
      inflightSolutions: new Map(),
    };
  }
  return globalForRepo.__tuppleSupabaseRepoCache;
}

function promptKey(prompts: WordTuple): string {
  return [...prompts]
    .map((w) => w.trim().toLowerCase())
    .sort()
    .join("|");
}

function rowToPuzzle(row: DbPuzzleRow): PuzzleDefinition {
  const diff: PuzzleDifficulty =
    row.difficulty === "easy" || row.difficulty === "hard"
      ? row.difficulty
      : "medium";
  const label = diff.charAt(0).toUpperCase() + diff.slice(1);
  return {
    id: row.id,
    dayNumber: row.day_number,
    title: row.title,
    difficulty: diff,
    description: `Daily Triad #${row.day_number} · ${label}`,
    prompts: row.prompts as WordTuple,
    optR1: row.opt_r1 !== null ? Number(row.opt_r1) : undefined,
    bestMaxD: row.best_max_d !== null ? Number(row.best_max_d) : undefined,
    bridges: row.bridges ?? undefined,
  };
}

/**
 * Loads the daily puzzle bank from Supabase `public.puzzles` (cached in memory
 * for 5 minutes), falling back cleanly to the local JSON bank when Supabase is
 * not yet configured or empty.
 */
export async function loadDailyPuzzleBank(
  store?: EmbeddingStore
): Promise<PuzzleDefinition[]> {
  const admin = getSupabaseAdmin();
  if (admin) {
    const cache = getCache();
    const now = Date.now();
    let rows: PuzzleDefinition[] | null = null;

    if (cache.puzzles && now - cache.puzzles.fetchedAt < CACHE_TTL_MS) {
      rows = cache.puzzles.rows;
    } else {
      if (!cache.inflightPuzzles) {
        cache.inflightPuzzles = (async () => {
          try {
            const { data, error } = await admin
              .from("puzzles")
              .select(
                "id, day_number, publish_date, title, difficulty, prompts, opt_r1, best_max_d, bridges"
              )
              .order("day_number", { ascending: true });

            if (!error && Array.isArray(data) && data.length > 0) {
              const mapped = (data as DbPuzzleRow[]).map(rowToPuzzle);
              cache.puzzles = { fetchedAt: Date.now(), rows: mapped };
              return mapped;
            }
            return null;
          } catch {
            return null;
          } finally {
            cache.inflightPuzzles = undefined;
          }
        })();
      }
      rows = await cache.inflightPuzzles;
    }

    if (rows && rows.length > 0) {
      if (!store) return rows;
      const supported = rows.filter((p) =>
        p.prompts.every((w) => store.hasWord(w))
      );
      if (supported.length > 0) return supported;
    }
  }

  return getDailyPuzzleBank(store);
}

export async function loadDailyPuzzle(
  store: EmbeddingStore,
  dayNumber?: number
): Promise<PuzzleDefinition> {
  const bank = await loadDailyPuzzleBank(store);
  const targetDay =
    typeof dayNumber === "number" && Number.isFinite(dayNumber) && dayNumber >= 1
      ? Math.floor(dayNumber)
      : getDailyDayNumber();
  return bank[(targetDay - 1) % bank.length];
}

export async function loadCuratedPuzzles(
  store?: EmbeddingStore
): Promise<PuzzleDefinition[]> {
  const bank = await loadDailyPuzzleBank(store);
  const todayDay = getDailyDayNumber();
  const windowSize = Math.min(10, todayDay, bank.length);
  const result: PuzzleDefinition[] = [];
  for (let i = 0; i < windowSize; i++) {
    const day = todayDay - i;
    result.push(bank[(day - 1) % bank.length]);
  }
  return result;
}

export async function loadRandomPuzzle(
  store: EmbeddingStore,
  excludeIds: string[] = []
): Promise<PuzzleDefinition> {
  const bank = await loadDailyPuzzleBank(store);
  const excluded = new Set(excludeIds.filter(Boolean));
  const eligible = bank.filter((p) => !excluded.has(p.id));
  const pool = eligible.length > 0 ? eligible : bank;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Loads a precomputed 3-round optimal line from Supabase `public.puzzle_solutions`
 * (cached per modelId + scoringKey), falling back to local daily-solutions.json.
 */
export async function loadPrecomputedSolution(opts: {
  puzzleId?: string;
  prompts?: WordTuple;
  modelId?: EmbeddingModelId;
  config?: ScoringConfig;
}): Promise<ThreeRoundSolution | null> {
  const targetModel: EmbeddingModelId = opts.modelId ?? "numberbatch";
  const targetKey = getScoringKey(opts.config ?? DEFAULT_SCORING_CONFIG);
  const admin = getSupabaseAdmin();

  if (admin) {
    const cache = getCache();
    const bucketKey = `${targetModel}::${targetKey}`;
    const now = Date.now();
    let bucket = cache.solutions.get(bucketKey);

    if (!bucket || now - bucket.fetchedAt >= CACHE_TTL_MS) {
      let pending = cache.inflightSolutions.get(bucketKey);
      if (!pending) {
        pending = (async () => {
          try {
            const [{ data: solRows, error: solErr }, puzzles] = await Promise.all([
              admin
                .from("puzzle_solutions")
                .select(
                  "puzzle_id, model_id, scoring_key, total_score, exact_total_score, rounds"
                )
                .eq("model_id", targetModel)
                .eq("scoring_key", targetKey),
              loadDailyPuzzleBank(),
            ]);

            if (!solErr && Array.isArray(solRows) && solRows.length > 0) {
              const puzzleById = new Map(puzzles.map((p) => [p.id, p]));
              const byId = new Map<string, ThreeRoundSolution>();
              const byPrompts = new Map<string, ThreeRoundSolution>();

              for (const row of solRows as DbSolutionRow[]) {
                const puz = puzzleById.get(row.puzzle_id);
                const prompts =
                  puz?.prompts ??
                  (row.rounds?.[0]?.prompts as WordTuple | undefined);
                if (!prompts || !Array.isArray(row.rounds) || row.rounds.length !== 3) {
                  continue;
                }
                const sol: ThreeRoundSolution = {
                  puzzleId: row.puzzle_id,
                  dayNumber: puz?.dayNumber,
                  prompts,
                  totalScore: row.total_score,
                  exactTotalScore: Number(row.exact_total_score),
                  rounds: row.rounds as [
                    OptimalRoundPlay,
                    OptimalRoundPlay,
                    OptimalRoundPlay,
                  ],
                  modelId: row.model_id as EmbeddingModelId,
                  scoringKey: row.scoring_key,
                };
                byId.set(sol.puzzleId, sol);
                byPrompts.set(promptKey(sol.prompts), sol);
              }

              const loaded = { fetchedAt: Date.now(), byId, byPrompts };
              cache.solutions.set(bucketKey, loaded);
              return loaded;
            }
            return null;
          } catch {
            return null;
          } finally {
            cache.inflightSolutions.delete(bucketKey);
          }
        })();
        cache.inflightSolutions.set(bucketKey, pending);
      }
      bucket = (await pending) ?? undefined;
    }

    if (bucket) {
      if (opts.puzzleId) {
        const hit = bucket.byId.get(opts.puzzleId);
        if (hit) return hit;
      }
      if (opts.prompts) {
        const hit = bucket.byPrompts.get(promptKey(opts.prompts));
        if (hit) return hit;
      }
    }
  }

  return getPrecomputedSolution(opts);
}

/** Clears in-memory Supabase puzzle/solution caches (useful after re-seeding). */
export function invalidatePuzzleRepoCache(): void {
  const cache = getCache();
  cache.puzzles = undefined;
  cache.solutions.clear();
}
