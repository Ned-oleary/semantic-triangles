#!/usr/bin/env node
/**
 * One-time master English lexicon embedding pipeline for Semantic Triangles.
 *
 * 1. Builds a ~116k clean lowercase English lexicon from local system
 *    dictionaries + WordNet + curated starter words.
 * 2. Batch-embeds all words using OpenAI text-embedding-3-large (256D).
 * 3. Computes the global mean vector over the ~37k common everyday English
 *    words, subtracts it from every word (removing single-word anisotropy),
 *    and re-normalizes every vector to unit length.
 * 4. Quantizes to compact Int8 (per-vector Float32 scale) into:
 *      - data/embeddings.bin (~30 MB)
 *      - data/vocab.tsv
 *      - data/embeddings.meta.json
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const SOURCES_DIR = path.join(DATA_DIR, "sources");
const MODEL = "text-embedding-3-large";
const DIMENSIONS = 256;
const BATCH_SIZE = 1500;
const CONCURRENCY = 6;

// Load OPENAI_API_KEY from .env.local if not already in environment
function loadApiKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("Missing OPENAI_API_KEY in environment or .env.local");
  }
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^OPENAI_API_KEY=(.+)$/);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("OPENAI_API_KEY not found in .env.local");
}

function loadDictWords(filePath) {
  if (!fs.existsSync(filePath)) return new Set();
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  const out = new Set();
  for (const raw of lines) {
    const w = raw.trim();
    if (/^[a-z]{2,24}$/.test(w)) out.add(w);
  }
  return out;
}

function loadFrequencyWords(filePath, minFreq = 15) {
  if (!fs.existsSync(filePath)) return new Set();
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  const out = new Set();
  for (const line of lines) {
    const spaceIdx = line.indexOf(" ");
    if (spaceIdx === -1) continue;
    const w = line.slice(0, spaceIdx);
    const freq = Number(line.slice(spaceIdx + 1));
    if (freq < minFreq) break; // FrequencyWords is sorted descending
    if (!/^[a-z]{2,24}$/.test(w)) continue;
    if (/(.)\1\1/.test(w)) continue; // filter elongated subtitle noise like "helloooo"
    out.add(w);
  }
  return out;
}

function loadWordNetLemmas(zipPath) {
  const all = new Set();
  const nouns = new Set();
  if (!fs.existsSync(zipPath)) return { all, nouns };

  const pyCode = `
import zipfile, re, json
rx = re.compile(r"^[a-z]{2,}$")
all_w, noun_w = set(), set()
with zipfile.ZipFile(${JSON.stringify(zipPath)}) as z:
    for name in ["wordnet/index.noun", "wordnet/index.verb", "wordnet/index.adj", "wordnet/index.adv"]:
        for line in z.read(name).decode("utf-8", errors="ignore").splitlines():
            if not line or line.startswith(" "): continue
            w = line.split()[0]
            if rx.match(w):
                all_w.add(w)
                if name.endswith("noun"):
                    noun_w.add(w)
print(json.dumps({"all": sorted(all_w), "nouns": sorted(noun_w)}))
`;
  const raw = execFileSync("python3", ["-c", pyCode], {
    maxBuffer: 32 * 1024 * 1024,
    encoding: "utf8",
  });
  const parsed = JSON.parse(raw);
  for (const w of parsed.all) all.add(w);
  for (const w of parsed.nouns) nouns.add(w);
  return { all, nouns };
}

function loadStarterWords() {
  const starterPath = path.join(ROOT, "lib/embeddings/starter-lexicon.ts");
  const out = new Set();
  if (!fs.existsSync(starterPath)) return out;
  const content = fs.readFileSync(starterPath, "utf8");
  for (const m of content.matchAll(/word:\s*"([a-z]+)"/g)) {
    out.add(m[1]);
  }
  return out;
}

async function embedBatch(apiKey, words, batchIdx, totalBatches) {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: MODEL,
          dimensions: DIMENSIONS,
          input: words,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        if ((res.status === 429 || res.status >= 500) && attempt <= 6) {
          const waitMs = Math.min(15000, 800 * Math.pow(2, attempt - 1));
          console.warn(
            `  [batch ${batchIdx + 1}/${totalBatches}] HTTP ${res.status}, retrying in ${waitMs}ms...`
          );
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new Error(`OpenAI API error ${res.status}: ${text}`);
      }

      const data = await res.json();
      const vectors = new Array(words.length);
      for (const item of data.data) {
        vectors[item.index] = item.embedding;
      }
      return {
        vectors,
        tokens: data.usage?.total_tokens ?? 0,
      };
    } catch (err) {
      if (err?.cause?.code === "ENOTFOUND") throw err;
      if (attempt <= 5) {
        const waitMs = 1000 * attempt;
        console.warn(
          `  [batch ${batchIdx + 1}/${totalBatches}] network error (${err.message}), retrying in ${waitMs}ms...`
        );
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw err;
    }
  }
}

async function main() {
  const startTime = Date.now();
  const apiKey = loadApiKey();

  console.log("1. Assembling master English lexicon...");
  const am = loadDictWords("/usr/share/dict/american-english");
  const br = loadDictWords("/usr/share/dict/british-english");
  const cr = loadDictWords("/usr/share/dict/cracklib-small");
  const alpha = loadDictWords(path.join(SOURCES_DIR, "words_alpha.txt"));
  const freqModern = loadFrequencyWords(
    path.join(SOURCES_DIR, "en_freq_full.txt"),
    15
  );
  const wn = loadWordNetLemmas("/home/ned/nltk_data/corpora/wordnet.zip");
  const starter = loadStarterWords();

  const unionSet = new Set([
    ...am,
    ...br,
    ...cr,
    ...alpha,
    ...freqModern,
    ...wn.all,
    ...starter,
  ]);
  const commonSet = new Set([...starter]);
  for (const w of am) {
    if (cr.has(w)) commonSet.add(w);
  }
  const commonNounSet = new Set([...starter]);
  for (const w of commonSet) {
    if (wn.nouns.has(w) && w.length >= 4 && w.length <= 10) {
      commonNounSet.add(w);
    }
  }

  const words = Array.from(unionSet).sort();
  const wordCount = words.length;
  console.log(
    `   Total words: ${wordCount.toLocaleString()} (common: ${commonSet.size.toLocaleString()}, puzzle nouns: ${commonNounSet.size.toLocaleString()})`
  );

  // Batch embed via OpenAI
  const batches = [];
  for (let i = 0; i < wordCount; i += BATCH_SIZE) {
    batches.push({ start: i, words: words.slice(i, i + BATCH_SIZE) });
  }

  console.log(
    `2. Embedding with ${MODEL} (${DIMENSIONS}D) across ${batches.length} batches (concurrency=${CONCURRENCY})...`
  );

  const flatFloat = new Float32Array(wordCount * DIMENSIONS);
  let totalTokens = 0;
  let completedBatches = 0;
  let nextBatchIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextBatchIdx++;
      if (idx >= batches.length) return;
      const batch = batches[idx];
      const { vectors, tokens } = await embedBatch(
        apiKey,
        batch.words,
        idx,
        batches.length
      );
      totalTokens += tokens;
      for (let j = 0; j < vectors.length; j++) {
        const vec = vectors[j];
        const baseOffset = (batch.start + j) * DIMENSIONS;
        for (let d = 0; d < DIMENSIONS; d++) {
          flatFloat[baseOffset + d] = vec[d];
        }
      }
      completedBatches++;
      if (completedBatches % 25 === 0 || completedBatches === batches.length) {
        const pct = Math.round((completedBatches / batches.length) * 100);
        console.log(
          `   Progress: ${completedBatches}/${batches.length} batches (${pct}%) · ${totalTokens.toLocaleString()} tokens`
        );
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const estCost = (totalTokens / 1_000_000) * 0.13;
  console.log(
    `   Embedding complete! ${totalTokens.toLocaleString()} tokens (~$${estCost.toFixed(4)})`
  );

  // 3. Mean-center using the common English subset, then re-normalize every vector to unit length
  console.log(
    `3. Mean-centering across ${commonSet.size.toLocaleString()} common words & re-normalizing...`
  );
  const mean = new Float64Array(DIMENSIONS);
  let meanCount = 0;
  for (let i = 0; i < wordCount; i++) {
    if (!commonSet.has(words[i])) continue;
    const base = i * DIMENSIONS;
    for (let d = 0; d < DIMENSIONS; d++) {
      mean[d] += flatFloat[base + d];
    }
    meanCount++;
  }
  for (let d = 0; d < DIMENSIONS; d++) {
    mean[d] /= meanCount || 1;
  }

  for (let i = 0; i < wordCount; i++) {
    const base = i * DIMENSIONS;
    let normSq = 0;
    for (let d = 0; d < DIMENSIONS; d++) {
      const centered = flatFloat[base + d] - mean[d];
      flatFloat[base + d] = centered;
      normSq += centered * centered;
    }
    const invNorm = 1 / (Math.sqrt(normSq) || 1);
    for (let d = 0; d < DIMENSIONS; d++) {
      flatFloat[base + d] *= invNorm;
    }
  }

  // 4. Sanity-check semantic quality & measure real distance distribution!
  const wordToIdx = new Map();
  words.forEach((w, i) => wordToIdx.set(w, i));

  function dotIdx(i, j) {
    const bi = i * DIMENSIONS;
    const bj = j * DIMENSIONS;
    let s = 0;
    for (let d = 0; d < DIMENSIONS; d++) s += flatFloat[bi + d] * flatFloat[bj + d];
    return s;
  }

  function distIdx(i, j) {
    return Math.sqrt(Math.max(0, 2 * (1 - dotIdx(i, j))));
  }

  // Check top nearest words to ["ocean", "ship", "whale"] centroid
  const samplePrompt = ["ocean", "ship", "whale"];
  const pIdxs = samplePrompt.map((w) => wordToIdx.get(w));
  const centroid = new Float32Array(DIMENSIONS);
  for (const pi of pIdxs) {
    for (let d = 0; d < DIMENSIONS; d++) centroid[d] += flatFloat[pi * DIMENSIONS + d] / 3;
  }
  const scores = [];
  for (let i = 0; i < wordCount; i++) {
    if (pIdxs.includes(i) || !commonSet.has(words[i])) continue;
    let sim = 0;
    const bi = i * DIMENSIONS;
    for (let d = 0; d < DIMENSIONS; d++) sim += flatFloat[bi + d] * centroid[d];
    scores.push([words[i], sim]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  console.log(
    `   Sanity check — top words near [ocean, ship, whale]: ${scores
      .slice(0, 12)
      .map(([w]) => w)
      .join(", ")}`
  );

  // Measure empirical pairwise Euclidean distance distribution across random common pairs
  const commonIndices = [];
  for (let i = 0; i < wordCount; i++) {
    if (commonSet.has(words[i])) commonIndices.push(i);
  }
  const randomDists = [];
  for (let s = 0; s < 5000; s++) {
    const a = commonIndices[Math.floor(Math.random() * commonIndices.length)];
    const b = commonIndices[Math.floor(Math.random() * commonIndices.length)];
    if (a !== b) randomDists.push(distIdx(a, b));
  }
  randomDists.sort((a, b) => a - b);
  const p05 = randomDists[Math.floor(randomDists.length * 0.05)];
  const p50 = randomDists[Math.floor(randomDists.length * 0.5)];
  const p95 = randomDists[Math.floor(randomDists.length * 0.95)];
  console.log(
    `   Empirical random common-pair Euclidean dist: p05=${p05.toFixed(3)}, median=${p50.toFixed(3)}, p95=${p95.toFixed(3)}`
  );

  // 5. Write compact Int8 binary + vocab TSV + metadata JSON
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const recordBytes = 4 + DIMENSIONS; // Float32 scale + DIMENSIONS Int8 values
  const binBuf = Buffer.allocUnsafe(16 + wordCount * recordBytes);
  binBuf.write("STV1", 0, 4, "ascii");
  binBuf.writeUInt32LE(wordCount, 4);
  binBuf.writeUInt32LE(DIMENSIONS, 8);
  binBuf.writeUInt32LE(1, 12); // flags: 1 = Int8 + Float32 scale

  for (let i = 0; i < wordCount; i++) {
    const srcBase = i * DIMENSIONS;
    let maxAbs = 0;
    for (let d = 0; d < DIMENSIONS; d++) {
      const a = Math.abs(flatFloat[srcBase + d]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs || 1;
    const dstBase = 16 + i * recordBytes;
    binBuf.writeFloatLE(scale, dstBase);
    for (let d = 0; d < DIMENSIONS; d++) {
      const q = Math.max(
        -127,
        Math.min(127, Math.round((flatFloat[srcBase + d] / scale) * 127))
      );
      binBuf.writeInt8(q, dstBase + 4 + d);
    }
  }

  const binPath = path.join(DATA_DIR, "embeddings.bin");
  fs.writeFileSync(binPath, binBuf);

  const vocabLines = words.map((w) => {
    let flags = 0;
    if (commonSet.has(w)) flags |= 1;
    if (commonNounSet.has(w)) flags |= 2;
    return `${w}\t${flags}`;
  });
  const vocabPath = path.join(DATA_DIR, "vocab.tsv");
  fs.writeFileSync(vocabPath, vocabLines.join("\n") + "\n", "utf8");

  const meta = {
    model: MODEL,
    dimensions: DIMENSIONS,
    wordCount,
    commonWordCount: commonSet.size,
    puzzleNounCount: commonNounSet.size,
    meanCentered: true,
    quantization: "int8-scaled",
    totalTokens,
    estimatedCostUsd: Number(estCost.toFixed(4)),
    empiricalRandomPairDist: {
      p05: Number(p05.toFixed(4)),
      median: Number(p50.toFixed(4)),
      p95: Number(p95.toFixed(4)),
    },
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(DATA_DIR, "embeddings.meta.json"),
    JSON.stringify(meta, null, 2) + "\n",
    "utf8"
  );

  const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
  const mb = (binBuf.byteLength / (1024 * 1024)).toFixed(1);
  console.log(
    `4. Wrote data/embeddings.bin (${mb} MB) + data/vocab.tsv in ${elapsedSec}s!`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
