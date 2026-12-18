#!/usr/bin/env node
/**
 * Builds a compact, git-committable & Vercel-bundleable production lexicon
 * under data/deploy/ (~40 MB total) from the local full Numberbatch store,
 * WordNet, and en_freq_full.txt:
 *
 *   - data/deploy/numberbatch.bin        (~36 MB, ~125k words x 300D Int8)
 *   - data/deploy/numberbatch-vocab.tsv  (~1.4 MB)
 *   - data/deploy/numberbatch.meta.json
 *   - data/deploy/word-rules.tsv         (~2.7 MB, rules for all deploy words)
 *   - data/deploy/familiar-words.txt     (~150 KB, top 20k everyday words for sharedNeighbor)
 *
 * Includes 100% of:
 *   - All common words (identical boardBounds, benchmarks, and 365 puzzle solutions)
 *   - All WordNet nouns, verbs, adjectives, adverbs, and irregular exceptions
 *   - Top 120,000 everyday English words from en_freq_full.txt
 *   - All 365 daily puzzle prompts & precomputed solution words
 *
 * Usage: npm run build:deploy-lexicon
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const DEPLOY_DIR = path.join(DATA_DIR, "deploy");
const WORDNET_ZIP = "/home/ned/nltk_data/corpora/wordnet.zip";

const pySelectScript = `
import zipfile, os, json

root = ${JSON.stringify(ROOT)}
data_dir = ${JSON.stringify(DATA_DIR)}
wn_zip = ${JSON.stringify(WORDNET_ZIP)}

keep = set()

# 1. All WordNet lemmas & irregular exceptions (so nouns, plurals, verbs/adjs/advs all validate accurately)
with zipfile.ZipFile(wn_zip) as zf:
    for p in ["noun", "verb", "adj", "adv"]:
        for line in zf.read(f"wordnet/index.{p}").decode("utf-8", errors="ignore").splitlines():
            if line and not line.startswith(" "):
                keep.add(line.split()[0])
        for line in zf.read(f"wordnet/{p}.exc").decode("utf-8", errors="ignore").splitlines():
            parts = line.split()
            if parts:
                keep.add(parts[0])

# 2. Top 120,000 everyday English words from en_freq_full.txt
freq_words_20k = []
freq_path = os.path.join(data_dir, "sources", "en_freq_full.txt")
if os.path.exists(freq_path):
    with open(freq_path, encoding="utf-8", errors="ignore") as f:
        for i, line in enumerate(f):
            if i >= 120000:
                break
            w = line.split()[0].lower()
            if w.isalpha():
                keep.add(w)
                if len(freq_words_20k) < 20000:
                    freq_words_20k.append(w)

# 3. All daily puzzle prompts & precomputed solution words
for fname in ["daily-puzzles.json", "daily-solutions.json"]:
    p = os.path.join(root, "lib", "embeddings", fname)
    if not os.path.exists(p):
        continue
    d = json.load(open(p, encoding="utf-8"))
    for item in d.get("puzzles", []):
        for w in item.get("prompts", []):
            keep.add(w)
    for sol in d.get("solutions", []):
        for w in sol.get("prompts", []):
            keep.add(w)
        for r in sol.get("rounds", []):
            for w in r.get("prompts", []):
                keep.add(w)
            for w in r.get("guesses", []):
                keep.add(w)

print(json.dumps({"keep": sorted(keep), "familiar20k": freq_words_20k}))
`;

const { keep, familiar20k } = JSON.parse(
  execFileSync("python3", ["-c", pySelectScript], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
);
const keepSet = new Set(keep);

const srcBinPath = path.join(DATA_DIR, "numberbatch.bin");
const srcVocabPath = path.join(DATA_DIR, "numberbatch-vocab.tsv");
const srcRulesPath = path.join(DATA_DIR, "word-rules.tsv");

const srcBuf = fs.readFileSync(srcBinPath);
const magic = srcBuf.toString("ascii", 0, 4);
if (magic !== "STV1") {
  throw new Error(`Unexpected magic header in numberbatch.bin: ${magic}`);
}
const D = srcBuf.readUInt32LE(8);
const recordBytes = 4 + D;

const srcVocabLines = fs
  .readFileSync(srcVocabPath, "utf8")
  .split(/\r?\n/)
  .filter(Boolean);

const keptIndices = [];
const keptVocabLines = [];
const keptWords = new Set();
let commonCount = 0;

for (let i = 0; i < srcVocabLines.length; i++) {
  const line = srcVocabLines[i];
  const tab = line.indexOf("\t");
  const word = tab === -1 ? line : line.slice(0, tab);
  const flag = tab === -1 ? 0 : Number(line.slice(tab + 1)) || 0;
  // Always keep every common/puzzle word + every WordNet/top-120k/puzzle word
  if ((flag & 1) || (flag & 2) || keepSet.has(word)) {
    keptIndices.push(i);
    keptVocabLines.push(line);
    keptWords.add(word);
    if (flag & 1) commonCount++;
  }
}

fs.mkdirSync(DEPLOY_DIR, { recursive: true });

// Write compact STV1 binary
const outBuf = Buffer.allocUnsafe(16 + keptIndices.length * recordBytes);
outBuf.write("STV1", 0, 4, "ascii");
outBuf.writeUInt32LE(keptIndices.length, 4);
outBuf.writeUInt32LE(D, 8);
outBuf.writeUInt32LE(0, 12);

for (let k = 0; k < keptIndices.length; k++) {
  const srcOff = 16 + keptIndices[k] * recordBytes;
  const dstOff = 16 + k * recordBytes;
  srcBuf.copy(outBuf, dstOff, srcOff, srcOff + recordBytes);
}

fs.writeFileSync(path.join(DEPLOY_DIR, "numberbatch.bin"), outBuf);
fs.writeFileSync(
  path.join(DEPLOY_DIR, "numberbatch-vocab.tsv"),
  keptVocabLines.join("\n") + "\n",
  "utf8"
);
fs.writeFileSync(
  path.join(DEPLOY_DIR, "numberbatch.meta.json"),
  JSON.stringify(
    {
      model: "conceptnet-numberbatch-19.08-en-deploy",
      dimensions: D,
      wordCount: keptIndices.length,
      commonWordCount: commonCount,
      builtAt: new Date().toISOString(),
    },
    null,
    2
  ) + "\n",
  "utf8"
);

// Write matching compact word-rules.tsv (only rules for words in deploy lexicon)
const keptRuleLines = [];
for (const line of fs.readFileSync(srcRulesPath, "utf8").split(/\r?\n/)) {
  if (!line) continue;
  const tab = line.indexOf("\t");
  const w = tab === -1 ? line : line.slice(0, tab);
  if (keptWords.has(w)) keptRuleLines.push(line);
}
fs.writeFileSync(
  path.join(DEPLOY_DIR, "word-rules.tsv"),
  keptRuleLines.join("\n") + "\n",
  "utf8"
);

// Write compact top-20k familiar words list for sharedNeighbor on Vercel
fs.writeFileSync(
  path.join(DEPLOY_DIR, "familiar-words.txt"),
  familiar20k.join("\n") + "\n",
  "utf8"
);

const binMb = (outBuf.length / (1024 * 1024)).toFixed(2);
const rulesMb = (
  fs.statSync(path.join(DEPLOY_DIR, "word-rules.tsv")).size /
  (1024 * 1024)
).toFixed(2);
const vocabMb = (
  fs.statSync(path.join(DEPLOY_DIR, "numberbatch-vocab.tsv")).size /
  (1024 * 1024)
).toFixed(2);

console.log(`Built production deploy bundle in ${DEPLOY_DIR}:`);
console.log(`  numberbatch.bin:       ${binMb} MB (${keptIndices.length.toLocaleString()} words, ${commonCount.toLocaleString()} common, ${D}D)`);
console.log(`  numberbatch-vocab.tsv: ${vocabMb} MB`);
console.log(`  word-rules.tsv:        ${rulesMb} MB (${keptRuleLines.length.toLocaleString()} rules)`);
console.log(`  familiar-words.txt:    ${familiar20k.length.toLocaleString()} words`);
