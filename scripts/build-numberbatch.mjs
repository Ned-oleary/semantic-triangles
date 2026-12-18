#!/usr/bin/env node
/**
 * Streams ConceptNet Numberbatch 19.08 English (300D), extracts all clean
 * single-word lowercase English entries, mean-centers across common English
 * words, re-normalizes to unit length, and writes our compact STV1 binary:
 *   - data/numberbatch.bin
 *   - data/numberbatch-vocab.tsv
 *   - data/numberbatch.meta.json
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const GZ_PATH = path.join(DATA_DIR, "sources", "numberbatch-en-19.08.txt.gz");

function loadDictWords(filePath) {
  if (!fs.existsSync(filePath)) return new Set();
  const out = new Set();
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const w = raw.trim();
    if (/^[a-z]{2,24}$/.test(w)) out.add(w);
  }
  return out;
}

function loadWordNetNouns(zipPath) {
  const nouns = new Set();
  if (!fs.existsSync(zipPath)) return nouns;
  const pyCode = `
import zipfile, re, json
rx = re.compile(r"^[a-z]{4,10}$")
noun_w = set()
with zipfile.ZipFile(${JSON.stringify(zipPath)}) as z:
    for line in z.read("wordnet/index.noun").decode("utf-8", errors="ignore").splitlines():
        if not line or line.startswith(" "): continue
        w = line.split()[0]
        if rx.match(w): noun_w.add(w)
print(json.dumps(sorted(noun_w)))
`;
  const raw = execFileSync("python3", ["-c", pyCode], {
    maxBuffer: 16 * 1024 * 1024,
    encoding: "utf8",
  });
  for (const w of JSON.parse(raw)) nouns.add(w);
  return nouns;
}

async function main() {
  const startTime = Date.now();
  if (!fs.existsSync(GZ_PATH)) {
    throw new Error(`Missing ${GZ_PATH}`);
  }

  console.log("1. Loading common-word & puzzle-noun sets...");
  const am = loadDictWords("/usr/share/dict/american-english");
  const cr = loadDictWords("/usr/share/dict/cracklib-small");
  const wnNouns = loadWordNetNouns("/home/ned/nltk_data/corpora/wordnet.zip");

  const commonSet = new Set();
  for (const w of am) {
    if (cr.has(w)) commonSet.add(w);
  }
  const puzzleNounSet = new Set();
  for (const w of commonSet) {
    if (wnNouns.has(w) && w.length >= 4 && w.length <= 10) {
      puzzleNounSet.add(w);
    }
  }

  console.log("2. Streaming numberbatch-en-19.08.txt.gz (filtering single-word [a-z]{2,24})...");
  const rl = readline.createInterface({
    input: fs.createReadStream(GZ_PATH).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });

  let dimensions = 300;
  let lineNum = 0;
  const words = [];
  const rawChunks = [];

  for await (const line of rl) {
    lineNum++;
    if (lineNum === 1) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) dimensions = Number(parts[1]) || 300;
      continue;
    }
    const firstSpace = line.indexOf(" ");
    if (firstSpace <= 1 || firstSpace > 24) continue;
    const word = line.slice(0, firstSpace);
    if (!/^[a-z]{2,24}$/.test(word)) continue;

    const parts = line.slice(firstSpace + 1).split(" ");
    if (parts.length !== dimensions) continue;

    const vec = new Float32Array(dimensions);
    for (let d = 0; d < dimensions; d++) {
      vec[d] = Number(parts[d]);
    }
    words.push(word);
    rawChunks.push(vec);
  }

  const wordCount = words.length;
  console.log(
    `   Parsed ${wordCount.toLocaleString()} single-word English vectors (${dimensions}D) in ${((Date.now() - startTime) / 1000).toFixed(1)}s`
  );

  // Sort alphabetically for tidy vocab.tsv
  const order = Array.from({ length: wordCount }, (_, i) => i).sort((a, b) =>
    words[a].localeCompare(words[b])
  );

  const sortedWords = new Array(wordCount);
  const flatFloat = new Float32Array(wordCount * dimensions);
  for (let i = 0; i < wordCount; i++) {
    const srcIdx = order[i];
    sortedWords[i] = words[srcIdx];
    flatFloat.set(rawChunks[srcIdx], i * dimensions);
  }

  // Mean-center across common English words & re-normalize to unit length
  console.log("3. Mean-centering across common English words & re-normalizing...");
  const mean = new Float64Array(dimensions);
  let commonCount = 0;
  let puzzleNounCount = 0;
  for (let i = 0; i < wordCount; i++) {
    if (commonSet.has(sortedWords[i])) {
      commonCount++;
      const base = i * dimensions;
      for (let d = 0; d < dimensions; d++) mean[d] += flatFloat[base + d];
    }
    if (puzzleNounSet.has(sortedWords[i])) puzzleNounCount++;
  }
  for (let d = 0; d < dimensions; d++) mean[d] /= commonCount || 1;

  for (let i = 0; i < wordCount; i++) {
    const base = i * dimensions;
    let normSq = 0;
    for (let d = 0; d < dimensions; d++) {
      const c = flatFloat[base + d] - mean[d];
      flatFloat[base + d] = c;
      normSq += c * c;
    }
    const inv = 1 / (Math.sqrt(normSq) || 1);
    for (let d = 0; d < dimensions; d++) flatFloat[base + d] *= inv;
  }

  // Write STV1 binary + vocab TSV + meta JSON
  const recordBytes = 4 + dimensions;
  const binBuf = Buffer.allocUnsafe(16 + wordCount * recordBytes);
  binBuf.write("STV1", 0, 4, "ascii");
  binBuf.writeUInt32LE(wordCount, 4);
  binBuf.writeUInt32LE(dimensions, 8);
  binBuf.writeUInt32LE(1, 12);

  for (let i = 0; i < wordCount; i++) {
    const srcBase = i * dimensions;
    let maxAbs = 0;
    for (let d = 0; d < dimensions; d++) {
      const a = Math.abs(flatFloat[srcBase + d]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs || 1;
    const dstBase = 16 + i * recordBytes;
    binBuf.writeFloatLE(scale, dstBase);
    for (let d = 0; d < dimensions; d++) {
      const q = Math.max(
        -127,
        Math.min(127, Math.round((flatFloat[srcBase + d] / scale) * 127))
      );
      binBuf.writeInt8(q, dstBase + 4 + d);
    }
  }

  fs.writeFileSync(path.join(DATA_DIR, "numberbatch.bin"), binBuf);

  const vocabLines = sortedWords.map((w) => {
    let flags = 0;
    if (commonSet.has(w)) flags |= 1;
    if (puzzleNounSet.has(w)) flags |= 2;
    return `${w}\t${flags}`;
  });
  fs.writeFileSync(
    path.join(DATA_DIR, "numberbatch-vocab.tsv"),
    vocabLines.join("\n") + "\n",
    "utf8"
  );

  const meta = {
    model: "conceptnet-numberbatch-19.08",
    dimensions,
    wordCount,
    commonWordCount: commonCount,
    puzzleNounCount,
    meanCentered: true,
    quantization: "int8-scaled",
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(DATA_DIR, "numberbatch.meta.json"),
    JSON.stringify(meta, null, 2) + "\n",
    "utf8"
  );

  const mb = (binBuf.byteLength / (1024 * 1024)).toFixed(1);
  console.log(
    `4. Wrote data/numberbatch.bin (${mb} MB, ${wordCount.toLocaleString()} words, ${commonCount.toLocaleString()} common) in ${((Date.now() - startTime) / 1000).toFixed(1)}s!`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
