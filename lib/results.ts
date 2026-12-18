import type { EmbeddingModelId, WordTuple } from "./embeddings/types";
import type { PyramidMetrics, RoundGeometry } from "./geometry";

/**
 * The player's own scores and per-puzzle progress, kept in this browser.
 */
const KEY = "tupple:scores";
const LEGACY_KEY = "semantic-triangles:scores";
const SESSION_KEY = "tupple:session";
const LEGACY_SESSION_KEY = "semantic-triangles:session";
const GAME_PREFIX = "tupple:game:";
const GAME_INDEX_KEY = "tupple:game-index";
const MAX_SAVED_GAMES = 60;

export type SavedScores = Record<string, number>;

export interface SavedCompletedRound {
  roundNumber: 1 | 2 | 3;
  prompts: WordTuple;
  guesses: WordTuple;
  geometry: RoundGeometry;
}

export interface SavedGameState {
  version: 1;
  puzzleId: string;
  modelId: EmbeddingModelId;
  attemptId?: string;
  phase: "input" | "review" | "complete";
  completedRounds: SavedCompletedRound[];
  roundPyramids: PyramidMetrics[];
  updatedAt: number;
}

/**
 * Stable anonymous browser session ID so completed games can be tracked
 * in Postgres today and linked to a Supabase Auth account later.
 */
export function getAnonSessionId(): string | undefined {
  try {
    let existing =
      window.localStorage.getItem(SESSION_KEY) ??
      window.localStorage.getItem(LEGACY_SESSION_KEY);
    if (!existing) {
      existing =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `anon-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    window.localStorage.setItem(SESSION_KEY, existing);
    return existing;
  } catch {
    return undefined;
  }
}

export function readScores(): SavedScores {
  try {
    const raw =
      window.localStorage.getItem(KEY) ??
      window.localStorage.getItem(LEGACY_KEY) ??
      "{}";
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const scores: SavedScores = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) scores[id] = value;
    }
    return scores;
  } catch {
    // Private browsing, storage turned off, or a damaged entry.
    return {};
  }
}

export function saveScore(puzzleId: string, score: number) {
  try {
    const scores = readScores();
    if (scores[puzzleId] !== undefined && scores[puzzleId] >= score) return;
    scores[puzzleId] = score;
    window.localStorage.setItem(KEY, JSON.stringify(scores));
    window.dispatchEvent(new Event("tupple:scores-updated"));
  } catch {
    // Nothing to do: the list of puzzles just won't show this score.
  }
}

/**
 * Merges cloud-saved best scores into localStorage (keeping the highest score
 * per puzzle) and notifies open views such as the archive list.
 */
export function mergeScores(remote: SavedScores): SavedScores {
  const local = readScores();
  let changed = false;
  for (const [id, score] of Object.entries(remote)) {
    if (typeof score !== "number" || !Number.isFinite(score)) continue;
    if (local[id] === undefined || score > local[id]) {
      local[id] = score;
      changed = true;
    }
  }
  if (changed) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(local));
      window.dispatchEvent(new Event("tupple:scores-updated"));
    } catch {
      // ignore storage errors
    }
  }
  return local;
}

export function countProgressWords(state: {
  completedRounds: { length: number };
  roundPyramids: { length: number };
}): number {
  return state.completedRounds.length * 3 + state.roundPyramids.length;
}

export function readGameState(puzzleId: string): SavedGameState | null {
  try {
    const raw = window.localStorage.getItem(`${GAME_PREFIX}${puzzleId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedGameState>;
    if (
      parsed?.version !== 1 ||
      parsed.puzzleId !== puzzleId ||
      !Array.isArray(parsed.completedRounds) ||
      !Array.isArray(parsed.roundPyramids)
    ) {
      return null;
    }
    if (
      parsed.phase !== "input" &&
      parsed.phase !== "review" &&
      parsed.phase !== "complete"
    ) {
      return null;
    }
    return parsed as SavedGameState;
  } catch {
    return null;
  }
}

export function saveGameState(state: SavedGameState): void {
  try {
    window.localStorage.setItem(
      `${GAME_PREFIX}${state.puzzleId}`,
      JSON.stringify(state)
    );
    const rawIdx = window.localStorage.getItem(GAME_INDEX_KEY);
    const ids: string[] = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const next = [
      state.puzzleId,
      ...ids.filter((id) => id !== state.puzzleId),
    ];
    while (next.length > MAX_SAVED_GAMES) {
      const oldest = next.pop();
      if (oldest) window.localStorage.removeItem(`${GAME_PREFIX}${oldest}`);
    }
    window.localStorage.setItem(GAME_INDEX_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota / private browsing errors
  }
}

export function clearGameState(puzzleId: string): void {
  try {
    window.localStorage.removeItem(`${GAME_PREFIX}${puzzleId}`);
    const rawIdx = window.localStorage.getItem(GAME_INDEX_KEY);
    if (rawIdx) {
      const ids = (JSON.parse(rawIdx) as string[]).filter(
        (id) => id !== puzzleId
      );
      window.localStorage.setItem(GAME_INDEX_KEY, JSON.stringify(ids));
    }
  } catch {
    // Ignore storage errors
  }
}
