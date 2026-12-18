import {
  computeSpreadTierFromBenchmark,
  evaluateSinglePyramid,
  gradeDistance,
  readPyramidMetricValue,
  type BoardCalibration,
  type MetricRanges,
  type SquishMetricKey,
  type GuessTriangleBenchmark,
  type PyramidBenchmark,
  type PyramidMetrics,
  type TriangleMetrics,
} from "../geometry";
import { SQUISH_METRIC_INFO } from "../scoring";
import { BinaryEmbeddingStore } from "./binary-store";
import dailyPuzzlesJson from "./daily-puzzles.json";
import {
  CURATED_PUZZLES,
  EMBEDDING_DIMENSIONS,
  STARTER_LEXICON,
} from "./starter-lexicon";
import type {
  AvailableModelInfo,
  EmbeddingModelId,
  EmbeddingStore,
  EmbeddingStoreMetadata,
  LexiconWordInfo,
  PuzzleDefinition,
  PuzzleDifficulty,
  WordTuple,
  WordValidationIssue,
} from "./types";
import { getWordRules } from "./word-rules";

/**
 * Placeholder blocklist for overly vague words / future moderation rules.
 * Easy to expand or load from a database without re-embedding the corpus.
 */
const BLOCKED_WORDS = new Set<string>([
  "thing",
  "things",
  "stuff",
  "object",
  "something",
  "anything",
  "everything",
  "nothing",
]);

class StarterEmbeddingStore implements EmbeddingStore {
  private readonly vectors = new Map<string, number[]>();
  private readonly wordInfos: LexiconWordInfo[];

  constructor() {
    this.wordInfos = STARTER_LEXICON.map(({ word, domain, vector }) => {
      this.vectors.set(word, vector);
      return { word, domain, isCommon: true, isPuzzleNoun: true };
    }).sort((a, b) => a.word.localeCompare(b.word));
  }

  getMetadata(): EmbeddingStoreMetadata {
    return {
      id: "starter",
      name: "Starter Semantic Lexicon",
      version: "0.1.0",
      dimensions: EMBEDDING_DIMENSIONS,
      wordCount: this.wordInfos.length,
      commonWordCount: this.wordInfos.length,
      isStarterLexicon: true,
    };
  }

  normalizeWord(raw: string): string {
    return raw.trim().toLowerCase();
  }

  hasWord(word: string): boolean {
    return this.vectors.has(this.normalizeWord(word));
  }

  isBlockedWord(word: string): boolean {
    return BLOCKED_WORDS.has(this.normalizeWord(word));
  }

  getVector(word: string): number[] | null {
    return this.vectors.get(this.normalizeWord(word)) ?? null;
  }

  listWords(): LexiconWordInfo[] {
    return this.wordInfos;
  }

  getPuzzleCandidateWords(): string[] {
    return this.wordInfos.map((w) => w.word);
  }

  searchWords(query: string, limit = 20): LexiconWordInfo[] {
    const q = this.normalizeWord(query);
    if (!q) return this.wordInfos.slice(0, limit);

    const prefixMatches: LexiconWordInfo[] = [];
    const containsMatches: LexiconWordInfo[] = [];

    for (const info of this.wordInfos) {
      if (info.word.startsWith(q)) {
        prefixMatches.push(info);
      } else if (info.word.includes(q) || info.domain.includes(q)) {
        containsMatches.push(info);
      }
    }

    return [...prefixMatches, ...containsMatches].slice(0, limit);
  }

  private distribution?: {key:string; calibration:BoardCalibration; means:number[]};

  benchmarkBase(prompts: WordTuple): BoardCalibration {
    const key = prompts.join("|");
    if (this.distribution?.key === key) return this.distribution.calibration;
    const vectors = prompts.map(w=>this.getVector(w)!) as [number[],number[],number[]];
    const samples = this.wordInfos.filter(({word})=>!prompts.includes(word) && !this.isBlockedWord(word))
      .map(({word})=>evaluateSinglePyramid(prompts,vectors,word,this.getVector(word)!).pyramid);
    const absolute = {} as MetricRanges;
    const relative = {} as MetricRanges;
    for (const metric of Object.keys(SQUISH_METRIC_INFO) as SquishMetricKey[]) {
      const {best,worst}=SQUISH_METRIC_INFO[metric];
      absolute[metric]={best,randomMedian:worst};
      const values=samples.map(p=>readPyramidMetricValue(p,metric)).sort((x,y)=>x-y);
      relative[metric]={best:values[0],randomMedian:values[Math.floor(values.length/2)]};
    }
    const calibration={absolute,relative};
    this.distribution={key,calibration,means:samples.map(p=>p.meanDistanceToPrompts)};
    return calibration;
  }

  benchmarkPyramid(prompts: WordTuple,pyramid: PyramidMetrics): PyramidBenchmark {
    const {absolute,relative}=this.benchmarkBase(prompts);
    const {means}=this.distribution!;
    const percentile=100*means.filter(d=>d>=pyramid.meanDistanceToPrompts).length/means.length;
    return {
      percentile,metricBounds:absolute,boardBounds:relative,
      bestMeanDist:absolute.meanPromptDistance.best,
      randomMedianMeanDist:absolute.meanPromptDistance.randomMedian,
      bestHeight:absolute.perpendicularHeight.best,
      randomMedianHeight:absolute.perpendicularHeight.randomMedian,
      ...gradeDistance(readPyramidMetricValue(pyramid,"centroidMaxBlend"),absolute.centroidMaxBlend,relative.centroidMaxBlend)
    };
  }

  benchmarkGuessTriangle(
    _prompts: WordTuple,
    baseTriangle: TriangleMetrics,
    guessTriangle: TriangleMetrics
  ): GuessTriangleBenchmark {
    const localP10Area = 0.25;
    const localMedianArea = 0.42;
    const localP90Area = 0.58;
    const { spreadRatio, visualScale, tier } = computeSpreadTierFromBenchmark(
      guessTriangle.area,
      localP10Area,
      localMedianArea,
      localP90Area
    );
    const localPercentile = Math.max(
      0,
      Math.min(100, Math.round(spreadRatio * 100))
    );
    return {
      localPercentile,
      spreadRatio,
      localP10Area,
      localMedianArea,
      localP90Area,
      baseAreaRatio:
        baseTriangle.area > 0
          ? Number((guessTriangle.area / baseTriangle.area).toFixed(3))
          : 1,
      visualScale,
      tier,
    };
  }
}

const STORE_SCHEMA_VERSION = 11;

// Keep loaded binary stores cached on globalThis across Next.js dev HMR
const globalForStores = globalThis as unknown as {
  __semanticTrianglesStores?: Map<EmbeddingModelId, EmbeddingStore>;
  __semanticTrianglesStoresVersion?: number;
};

function getStoreMap(): Map<EmbeddingModelId, EmbeddingStore> {
  if (
    !globalForStores.__semanticTrianglesStores ||
    globalForStores.__semanticTrianglesStoresVersion !== STORE_SCHEMA_VERSION
  ) {
    globalForStores.__semanticTrianglesStores = new Map();
    globalForStores.__semanticTrianglesStoresVersion = STORE_SCHEMA_VERSION;
  }
  return globalForStores.__semanticTrianglesStores;
}

export function getAvailableEmbeddingModels(): AvailableModelInfo[] {
  const models: AvailableModelInfo[] = [];
  if (BinaryEmbeddingStore.resolveModelPaths("numberbatch").exists) {
    models.push({
      id: "numberbatch",
      label: "ConceptNet Numberbatch (300D)",
      description: "358k words · zero spelling bias · human knowledge graph + Word2Vec + GloVe",
    });
  }
  if (BinaryEmbeddingStore.resolveModelPaths("openai").exists) {
    models.push({
      id: "openai",
      label: "OpenAI text-embedding-3-large (256D)",
      description: "462k words · modern neural embeddings",
    });
  }
  if (models.length === 0) {
    models.push({
      id: "starter",
      label: "Starter Lexicon (48D)",
      description: "240 curated starter words",
    });
  }
  return models;
}

export function parseModelId(raw: unknown): EmbeddingModelId | undefined {
  if (raw === "numberbatch" || raw === "openai" || raw === "starter") {
    return raw;
  }
  return undefined;
}

export function getEmbeddingStore(
  requestedModel?: EmbeddingModelId
): EmbeddingStore {
  const stores = getStoreMap();
  const nbPaths = BinaryEmbeddingStore.resolveModelPaths("numberbatch");
  const oaPaths = BinaryEmbeddingStore.resolveModelPaths("openai");

  let target: EmbeddingModelId;
  if (requestedModel === "numberbatch" && nbPaths.exists) {
    target = "numberbatch";
  } else if (requestedModel === "openai" && oaPaths.exists) {
    target = "openai";
  } else if (requestedModel === "starter") {
    target = "starter";
  } else if (nbPaths.exists) {
    // Default to ConceptNet Numberbatch when installed
    target = "numberbatch";
  } else if (oaPaths.exists) {
    target = "openai";
  } else {
    target = "starter";
  }

  const existing = stores.get(target);
  if (existing) return existing;

  let created: EmbeddingStore;
  if (target === "numberbatch") {
    created = new BinaryEmbeddingStore(
      "numberbatch",
      "ConceptNet Numberbatch",
      nbPaths.binPath,
      nbPaths.vocabPath,
      nbPaths.metaPath,
      BLOCKED_WORDS
    );
  } else if (target === "openai") {
    created = new BinaryEmbeddingStore(
      "openai",
      "OpenAI text-embedding-3-large",
      oaPaths.binPath,
      oaPaths.vocabPath,
      oaPaths.metaPath,
      BLOCKED_WORDS
    );
  } else {
    created = new StarterEmbeddingStore();
  }

  stores.set(target, created);
  return created;
}

interface RawDailyPuzzle {
  id: string;
  dayNumber: number;
  title: string;
  difficulty: string;
  prompts: string[];
  optR1?: number;
  bestMaxD?: number;
  bridges?: number;
}

const DAILY_PUZZLE_EPOCH_MS = Date.parse(
  `${dailyPuzzlesJson.epochDate}T00:00:00Z`
);

const DAILY_PUZZLE_BANK: PuzzleDefinition[] = (
  dailyPuzzlesJson.puzzles as RawDailyPuzzle[]
).map((p) => {
  const diff = (
    p.difficulty === "easy" || p.difficulty === "hard" ? p.difficulty : "medium"
  ) as PuzzleDifficulty;
  const label = diff.charAt(0).toUpperCase() + diff.slice(1);
  return {
    id: p.id,
    dayNumber: p.dayNumber,
    title: p.title,
    difficulty: diff,
    description: `Daily Triad #${p.dayNumber} · ${label}`,
    prompts: p.prompts as WordTuple,
    optR1: p.optR1,
    bestMaxD: p.bestMaxD,
    bridges: p.bridges,
  };
});

export function getDailyPuzzleBank(store?: EmbeddingStore): PuzzleDefinition[] {
  if (!store) return DAILY_PUZZLE_BANK;
  const supported = DAILY_PUZZLE_BANK.filter((p) =>
    p.prompts.every((w) => store.hasWord(w))
  );
  return supported.length > 0 ? supported : CURATED_PUZZLES;
}

export function getDailyDayNumber(now: Date = new Date()): number {
  const utcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const diffDays = Math.floor((utcMidnight - DAILY_PUZZLE_EPOCH_MS) / 86_400_000);
  return Math.max(1, diffDays + 1);
}

export function getDailyPuzzle(
  store: EmbeddingStore,
  dayNumber?: number
): PuzzleDefinition {
  const bank = getDailyPuzzleBank(store);
  const targetDay =
    typeof dayNumber === "number" && Number.isFinite(dayNumber) && dayNumber >= 1
      ? Math.floor(dayNumber)
      : getDailyDayNumber();
  return bank[(targetDay - 1) % bank.length];
}

export function getCuratedPuzzles(store?: EmbeddingStore): PuzzleDefinition[] {
  const bank = getDailyPuzzleBank(store);
  const todayIdx = (getDailyDayNumber() - 1) % bank.length;
  const windowSize = Math.min(10, bank.length);
  const result: PuzzleDefinition[] = [];
  for (let i = 0; i < windowSize; i++) {
    result.push(bank[(todayIdx + i) % bank.length]);
  }
  return result;
}

export function getRandomPuzzle(
  store: EmbeddingStore,
  excludeIds: string[] = []
): PuzzleDefinition {
  const bank = getDailyPuzzleBank(store);
  const excluded = new Set(excludeIds.filter(Boolean));
  const eligible = bank.filter((p) => !excluded.has(p.id));
  const pool = eligible.length > 0 ? eligible : bank;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function validateRoundSubmission(
  store: EmbeddingStore,
  prompts: WordTuple,
  guesses: WordTuple,
  priorUsedWords: string[] = []
): {
  valid: boolean;
  normalizedPrompts: WordTuple;
  normalizedGuesses: WordTuple;
  issues: WordValidationIssue[];
} {
  const normalizedPrompts = prompts.map((w) =>
    store.normalizeWord(w)
  ) as WordTuple;
  const normalizedGuesses = guesses.map((w) =>
    store.normalizeWord(w)
  ) as WordTuple;

  const disallowed = new Set<string>([
    ...normalizedPrompts,
    ...priorUsedWords.map((w) => store.normalizeWord(w)),
  ]);

  const rules = getWordRules();
  const seenInRound = new Map<string, number>();
  const seenWordsSoFar: string[] = Array.from(disallowed);
  const issues: WordValidationIssue[] = [];

  normalizedGuesses.forEach((word, slotIndex) => {
    if (!word || !/^[a-z]+$/.test(word)) {
      issues.push({
        slotIndex,
        word,
        code: "INVALID_FORMAT",
        message: word
          ? "Please type one word, using letters only."
          : "Please type a word.",
      });
      return;
    }

    if (store.isBlockedWord(word)) {
      issues.push({
        slotIndex,
        word,
        code: "BLOCKED_WORD",
        message: `"${word}" isn't a word you can use here.`,
      });
      return;
    }

    if (!store.hasWord(word)) {
      issues.push({
        slotIndex,
        word,
        code: "NOT_IN_LEXICON",
        message: `We don't know the word "${word}".`,
      });
      return;
    }

    if (disallowed.has(word)) {
      issues.push({
        slotIndex,
        word,
        code: "ALREADY_USED_IN_GAME",
        message: `You've already used "${word}".`,
      });
      return;
    }

    const firstSlot = seenInRound.get(word);
    if (firstSlot !== undefined) {
      issues.push({
        slotIndex,
        word,
        code: "DUPLICATE_IN_ROUND",
        message: `You've already used "${word}".`,
      });
      return;
    }

    const rootConflict = rules.findRootConflict(word, seenWordsSoFar);
    if (rootConflict) {
      issues.push({
        slotIndex,
        word,
        code: "SAME_ROOT",
        message: `That's too similar to "${rootConflict}".`,
      });
      return;
    }

    const wordRule = rules.getRule(word);
    if (wordRule?.status === "P") {
      issues.push({
        slotIndex,
        word,
        code: "PLURAL_NOUN",
        message: wordRule.singular
          ? `Please use the singular, "${wordRule.singular}".`
          : "Please use a singular noun.",
      });
      return;
    }

    if (wordRule?.status === "X") {
      issues.push({
        slotIndex,
        word,
        code: "NOT_A_NOUN",
        message: "That needs to be a noun.",
      });
      return;
    }

    seenInRound.set(word, slotIndex);
    seenWordsSoFar.push(word);
  });

  return {
    valid: issues.length === 0,
    normalizedPrompts,
    normalizedGuesses,
    issues,
  };
}
