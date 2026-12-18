import dailyPuzzles from "./embeddings/daily-puzzles.json";

// Keep date lookups independent of the embedding files used to score a game.
const EPOCH_MS = Date.parse(`${dailyPuzzles.epochDate}T00:00:00Z`);
const DAY_MS = 86_400_000;

export function getDailyDayNumber(now: Date = new Date()): number {
  return Math.max(1, Math.floor((now.getTime() - EPOCH_MS) / DAY_MS) + 1);
}

export function puzzleDate(dayNumber: number) {
  return new Date(EPOCH_MS + (dayNumber - 1) * DAY_MS);
}
