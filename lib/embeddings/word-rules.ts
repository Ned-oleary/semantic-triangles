import fs from "node:fs";
import path from "node:path";

export type WordPartStatus = "N" | "P" | "X";

export interface WordRuleEntry {
  status: WordPartStatus;
  singular: string | null;
  rootKey: string;
}

class WordRulesIndex {
  private readonly map = new Map<string, WordRuleEntry>();
  private readonly loaded: boolean;

  constructor(tsvPath: string) {
    if (!fs.existsSync(tsvPath)) {
      this.loaded = false;
      return;
    }

    const raw = fs.readFileSync(tsvPath, "utf8");
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      if (!line) continue;
      const parts = line.split("\t");
      if (parts.length < 4) continue;
      const word = parts[0];
      const status = parts[1] as WordPartStatus;
      const singular = parts[2] || null;
      const rootKey = parts[3] || word;
      this.map.set(word, { status, singular, rootKey });
    }
    this.loaded = this.map.size > 0;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  getRule(rawWord: string): WordRuleEntry | null {
    const w = rawWord.trim().toLowerCase();
    return this.map.get(w) ?? null;
  }

  getRootKey(rawWord: string): string {
    const w = rawWord.trim().toLowerCase();
    const entry = this.map.get(w);
    if (entry) return entry.rootKey;
    // Lightweight fallback if rules file isn't built yet
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) {
      return w.slice(0, -1);
    }
    return w;
  }

  isValidSingularNoun(rawWord: string): boolean {
    if (!this.loaded) return true;
    const entry = this.getRule(rawWord);
    // If word is in rules, require status === "N"; otherwise allow (defensive fallback)
    return entry ? entry.status === "N" : true;
  }

  /**
   * Returns the first existing word in `usedWords` that shares a derivational
   * root family with `candidate`, or null if distinct.
   */
  findRootConflict(candidate: string, usedWords: Iterable<string>): string | null {
    const candRoot = this.getRootKey(candidate);
    for (const existing of usedWords) {
      const normExisting = existing.trim().toLowerCase();
      if (!normExisting) continue;
      if (this.getRootKey(normExisting) === candRoot) {
        return normExisting;
      }
    }
    return null;
  }
}

const RULES_VERSION = 1;

const globalForRules = globalThis as unknown as {
  __semanticTrianglesWordRules?: WordRulesIndex;
  __semanticTrianglesWordRulesVersion?: number;
};

export function getWordRules(): WordRulesIndex {
  if (
    !globalForRules.__semanticTrianglesWordRules ||
    globalForRules.__semanticTrianglesWordRulesVersion !== RULES_VERSION
  ) {
    const tsvPath = path.join(process.cwd(), "data", "word-rules.tsv");
    globalForRules.__semanticTrianglesWordRules = new WordRulesIndex(tsvPath);
    globalForRules.__semanticTrianglesWordRulesVersion = RULES_VERSION;
  }
  return globalForRules.__semanticTrianglesWordRules;
}
