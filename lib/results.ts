/**
 * The player's own scores, kept in this browser only. One number per puzzle:
 * the most points they've got on it.
 */
const KEY = "tupple:scores";
const LEGACY_KEY = "semantic-triangles:scores";
const SESSION_KEY = "tupple:session";
const LEGACY_SESSION_KEY = "semantic-triangles:session";

export type SavedScores = Record<string, number>;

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
