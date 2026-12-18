import type {
  BoardCalibration,
  GuessTriangleBenchmark,
  PyramidBenchmark,
  PyramidMetrics,
  TriangleMetrics,
} from "../geometry";

export type WordTuple = [string, string, string];

export type ValidationErrorCode =
  | "INVALID_FORMAT"
  | "NOT_IN_LEXICON"
  | "BLOCKED_WORD"
  | "NOT_A_NOUN"
  | "PLURAL_NOUN"
  | "SAME_ROOT"
  | "DUPLICATE_IN_ROUND"
  | "ALREADY_USED_IN_GAME";

export interface WordValidationIssue {
  slotIndex: number;
  word: string;
  code: ValidationErrorCode;
  message: string;
}

export interface LexiconWordInfo {
  word: string;
  domain: string;
  isCommon?: boolean;
  isPuzzleNoun?: boolean;
}

export type EmbeddingModelId = "numberbatch" | "openai" | "starter";

export interface AvailableModelInfo {
  id: EmbeddingModelId;
  label: string;
  description: string;
}

export interface EmbeddingStoreMetadata {
  id: EmbeddingModelId;
  name: string;
  version: string;
  model?: string;
  dimensions: number;
  wordCount: number;
  commonWordCount?: number;
  isStarterLexicon: boolean;
}

/**
 * Pluggable embedding store interface.
 * Swap this implementation later for a database (e.g. Postgres/pgvector, SQLite,
 * or a full GloVe/OpenAI embedding table) without changing game or geometry logic.
 */
export interface EmbeddingStore {
  getMetadata(): EmbeddingStoreMetadata;
  normalizeWord(raw: string): string;
  hasWord(word: string): boolean;
  isBlockedWord(word: string): boolean;
  getVector(word: string): number[] | null;
  listWords(): LexiconWordInfo[];
  getPuzzleCandidateWords(): string[];
  searchWords(query: string, limit?: number): LexiconWordInfo[];
  benchmarkBase(prompts: WordTuple): BoardCalibration;
  benchmarkPyramid(prompts: WordTuple, pyramid: PyramidMetrics): PyramidBenchmark;
  benchmarkGuessTriangle(
    prompts: WordTuple,
    baseTriangle: TriangleMetrics,
    guessTriangle: TriangleMetrics
  ): GuessTriangleBenchmark;
  /** An everyday word close to both words, when the store can name one. */
  sharedNeighbor?(a: string, b: string): string | null;
}

export interface PuzzleDefinition {
  id: string;
  title: string;
  description: string;
  prompts: WordTuple;
}
