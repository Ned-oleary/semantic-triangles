import { NextRequest, NextResponse } from "next/server";
import { logGuessEvent } from "@/lib/diagnostics/logger";
import { getEmbeddingStore, parseModelId } from "@/lib/embeddings/store";
import type { WordTuple, WordValidationIssue } from "@/lib/embeddings/types";
import { getWordRules } from "@/lib/embeddings/word-rules";
import { evaluateSinglePyramid } from "@/lib/geometry";
import { recordGuessEvent } from "@/lib/supabase/submissions-repo";

interface EvaluateGuessBody {
  model?: unknown;
  puzzleId?: unknown;
  anonSessionId?: unknown;
  prompts?: unknown;
  guess?: unknown;
  slotIndex?: unknown;
  priorUsedWords?: unknown;
}

function isStringTriple(value: unknown): value is WordTuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "string")
  );
}

export async function POST(request: NextRequest) {
  let body: EvaluateGuessBody;
  try {
    body = (await request.json()) as EvaluateGuessBody;
  } catch {
    return NextResponse.json(
      { valid: false, error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  if (!isStringTriple(body.prompts) || typeof body.guess !== "string") {
    return NextResponse.json(
      { valid: false, error: "prompts (3 strings) and guess (string) are required." },
      { status: 400 }
    );
  }

  const slotIndex =
    typeof body.slotIndex === "number" && body.slotIndex >= 0 && body.slotIndex <= 2
      ? body.slotIndex
      : 0;

  const store = getEmbeddingStore(parseModelId(body.model));
  const modelId = store.getMetadata().id;
  const normalizedPrompts = body.prompts.map((w) =>
    store.normalizeWord(w)
  ) as WordTuple;
  const normalizedGuess = store.normalizeWord(body.guess);

  const priorUsedWords = Array.isArray(body.priorUsedWords)
    ? body.priorUsedWords
        .filter((w): w is string => typeof w === "string")
        .map((w) => store.normalizeWord(w))
    : [];

  const disallowed = new Set<string>([...normalizedPrompts, ...priorUsedWords]);
  const rules = getWordRules();
  const wordRule = rules.getRule(normalizedGuess);

  let issue: WordValidationIssue | null = null;
  if (!normalizedGuess || !/^[a-z]+$/.test(normalizedGuess)) {
    issue = {
      slotIndex,
      word: normalizedGuess,
      code: "INVALID_FORMAT",
      message: "Please type one word, using letters only.",
    };
  } else if (store.isBlockedWord(normalizedGuess)) {
    issue = {
      slotIndex,
      word: normalizedGuess,
      code: "BLOCKED_WORD",
      message: `"${normalizedGuess}" isn't a word you can use here.`,
    };
  } else if (!store.hasWord(normalizedGuess)) {
    issue = {
      slotIndex,
      word: normalizedGuess,
      code: "NOT_IN_LEXICON",
      message: `We don't know the word "${normalizedGuess}".`,
    };
  } else if (disallowed.has(normalizedGuess)) {
    issue = {
      slotIndex,
      word: normalizedGuess,
      code: "ALREADY_USED_IN_GAME",
      message: `You've already used "${normalizedGuess}".`,
    };
  } else {
    const rootConflict = rules.findRootConflict(normalizedGuess, disallowed);
    if (rootConflict) {
      issue = {
        slotIndex,
        word: normalizedGuess,
        code: "SAME_ROOT",
        message: `That's too similar to "${rootConflict}".`,
      };
    } else if (wordRule?.status === "P") {
      issue = {
        slotIndex,
        word: normalizedGuess,
        code: "PLURAL_NOUN",
        message: wordRule.singular
          ? `Please use the singular, "${wordRule.singular}".`
          : "Please use a singular noun.",
      };
    } else if (wordRule?.status === "X") {
      issue = {
        slotIndex,
        word: normalizedGuess,
        code: "NOT_A_NOUN",
        message: "That needs to be a noun.",
      };
    }
  }

  const puzzleId = typeof body.puzzleId === "string" ? body.puzzleId : undefined;
  const anonSessionId =
    typeof body.anonSessionId === "string" ? body.anonSessionId : undefined;

  if (issue) {
    logGuessEvent({
      model: modelId,
      prompts: normalizedPrompts,
      guess: normalizedGuess,
      slotIndex,
      valid: false,
      issue,
    });
    recordGuessEvent({
      modelId,
      puzzleId,
      anonSessionId,
      slotIndex,
      prompts: normalizedPrompts,
      guess: normalizedGuess,
      valid: false,
      issue,
    });
    return NextResponse.json({ valid: false, issue }, { status: 400 });
  }

  const promptVectors = normalizedPrompts.map((w) => store.getVector(w));
  const guessVector = store.getVector(normalizedGuess);
  if (promptVectors.some((v) => v === null) || !guessVector) {
    return NextResponse.json(
      { valid: false, error: "Vector lookup failed." },
      { status: 400 }
    );
  }

  const result = evaluateSinglePyramid(
    normalizedPrompts,
    promptVectors as [number[], number[], number[]],
    normalizedGuess,
    guessVector,
    slotIndex
  );

  result.pyramid.benchmark = store.benchmarkPyramid(
    normalizedPrompts,
    result.pyramid
  );

  logGuessEvent({
    model: modelId,
    prompts: normalizedPrompts,
    guess: normalizedGuess,
    slotIndex,
    valid: true,
    pyramid: result.pyramid,
    baseTriangle: result.baseTriangle,
  });
  recordGuessEvent({
    modelId,
    puzzleId,
    anonSessionId,
    slotIndex,
    prompts: normalizedPrompts,
    guess: normalizedGuess,
    valid: true,
    pyramid: result.pyramid,
  });

  return NextResponse.json({
    valid: true,
    guess: normalizedGuess,
    ...result,
  });
}
