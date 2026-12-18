#!/usr/bin/env node
/**
 * Multi-core 3-round beam-search solver for Semantic Triangles daily puzzles.
 *
 * Searches the full unconstrained common valid singular noun pool (~16.7k nouns,
 * matching boardBounds calibration — zero artificial familiarity cap) to find
 * the highest-scoring 9-guess 3-round line for every puzzle in
 * lib/embeddings/daily-puzzles.json.
 *
 * Writes: lib/embeddings/daily-solutions.json  (server-only; never sent pre-game)
 * Usage:  node scripts/solve-puzzles.mjs [--workers 8] [--limit 365]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const PUZZLES_PATH = path.join(ROOT, "lib", "embeddings", "daily-puzzles.json");
const OUT_PATH = path.join(ROOT, "lib", "embeddings", "daily-solutions.json");

// Matches DEFAULT_SCORING_CONFIG in lib/scoring.ts
const SCORING_KEY =
  "centroidMaxBlend|triangleArea|product|abs=0.6|ws=1|wd=1|rm=1,1,1";
const ABS_BEST = 0.96;
const ABS_MED = 1.33;
const AREA_LOW = 0.44;
const AREA_HIGH = 0.73 * 1.06;

// Keep in sync with BLOCKED_WORDS in lib/embeddings/store.ts
const BLOCKED_WORDS = new Set([
  "fuck", "fucking", "fucked", "fucker", "shit", "shitty", "bitch", "asshole",
  "bastard", "cunt", "dick", "cock", "pussy", "slut", "whore", "nigger", "nigga",
  "faggot", "fag", "retard", "retarded", "kike", "chink", "spic", "wetback",
  "tranny", "dyke", "rape", "rapist", "pedophile", "nazi", "hitler",
]);

function loadCommonSpace() {
  const rules = new Map();
  for (const line of fs
    .readFileSync(path.join(DATA_DIR, "word-rules.tsv"), "utf8")
    .split(/\r?\n/)) {
    if (!line) continue;
    const [w, status, , rootKey] = line.split("\t");
    rules.set(w, { status, rootKey });
  }

  const buf = fs.readFileSync(path.join(DATA_DIR, "numberbatch.bin"));
  const D = buf.readUInt32LE(8);
  const rb = 4 + D;

  const vocabLines = fs
    .readFileSync(path.join(DATA_DIR, "numberbatch-vocab.tsv"), "utf8")
    .split(/\r?\n/);

  const allWords = [];
  const wordToRawIdx = new Map();
  const commonRawIndices = [];
  let idx = 0;
  for (const line of vocabLines) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    const w = tab === -1 ? line : line.slice(0, tab);
    const fl = tab === -1 ? 0 : Number(line.slice(tab + 1)) || 0;
    allWords.push(w);
    wordToRawIdx.set(w, idx);
    const r = rules.get(w);
    if (
      (fl & 1) &&
      !BLOCKED_WORDS.has(w) &&
      (!r || r.status === "N")
    ) {
      commonRawIndices.push(idx);
    }
    idx++;
  }

  const N = commonRawIndices.length;
  const vecs = new Float32Array(N * D);
  const cWords = new Array(N);
  const cRoots = new Array(N);

  for (let k = 0; k < N; k++) {
    const wi = commonRawIndices[k];
    const w = allWords[wi];
    cWords[k] = w;
    cRoots[k] = rules.get(w)?.rootKey ?? w;
    const off = 16 + wi * rb;
    const sc = buf.readFloatLE(off) / 127;
    const base = k * D;
    for (let d = 0; d < D; d++) {
      vecs[base + d] = buf.readInt8(off + 4 + d) * sc;
    }
  }

  function getVec(word) {
    const wi = wordToRawIdx.get(word);
    if (wi === undefined) throw new Error(`Missing word in Numberbatch: ${word}`);
    const off = 16 + wi * rb;
    const sc = buf.readFloatLE(off) / 127;
    const v = new Float32Array(D);
    for (let d = 0; d < D; d++) v[d] = buf.readInt8(off + 4 + d) * sc;
    return v;
  }

  function rootOf(word) {
    return rules.get(word)?.rootKey ?? word;
  }

  return { D, N, vecs, cWords, cRoots, getVec, rootOf };
}

function proximity(raw, best, med) {
  const span = Math.max(0.05, med - best);
  const t = Math.max(0, Math.min(1, (med - raw) / span));
  return Math.pow(t, 1.25);
}

function dispFromArea(area) {
  const t = Math.max(0, Math.min(1, (area - AREA_LOW) / (AREA_HIGH - AREA_LOW)));
  return Math.pow(t, 1.25);
}

function triAreaFromDots(dab, dac, dbc) {
  const uu = Math.max(0, 2 - 2 * dab);
  const vv = Math.max(0, 2 - 2 * dac);
  const uv = 1 - dab - dac + dbc;
  return 0.5 * Math.sqrt(Math.max(0, uu * vv - uv * uv));
}

function createSolver(space) {
  const { D, N, vecs, cWords, cRoots, getVec, rootOf } = space;
  const scratchBlends = new Float32Array(N);

  function scoreCandidates(prompts, usedRootsSet) {
    const pVecs = prompts.map(getVec);
    const pRoots = new Set(prompts.map(rootOf));
    const C = new Float32Array(D);
    for (let d = 0; d < D; d++) C[d] = (pVecs[0][d] + pVecs[1][d] + pVecs[2][d]) / 3;
    let cNormSq = 0;
    for (let d = 0; d < D; d++) cNormSq += C[d] * C[d];

    let boardCount = 0;
    const candList = [];
    for (let k = 0; k < N; k++) {
      const r = cRoots[k];
      if (pRoots.has(r)) continue;
      const base = k * D;
      let d0 = 0;
      let d1 = 0;
      let d2 = 0;
      for (let d = 0; d < D; d++) {
        const q = vecs[base + d];
        d0 += q * pVecs[0][d];
        d1 += q * pVecs[1][d];
        d2 += q * pVecs[2][d];
      }
      const minDot = d0 < d1 ? (d0 < d2 ? d0 : d2) : d1 < d2 ? d1 : d2;
      const maxD = Math.sqrt(Math.max(0, 2 - 2 * minDot));
      const centD = Math.sqrt(Math.max(0, 1 + cNormSq - 2 * ((d0 + d1 + d2) / 3)));
      const blend = 0.5 * centD + 0.5 * maxD;
      scratchBlends[boardCount++] = blend;

      if (!usedRootsSet.has(r)) {
        candList.push({ pos: k, word: cWords[k], root: r, blend, n: 0 });
      }
    }

    const sorted = new Float32Array(scratchBlends.subarray(0, boardCount));
    sorted.sort();
    const boardBest = sorted[Math.min(2, boardCount - 1)];
    const boardMed = sorted[Math.floor(boardCount * 0.5)];

    for (let i = 0; i < candList.length; i++) {
      const c = candList[i];
      c.n =
        0.6 * proximity(c.blend, ABS_BEST, ABS_MED) +
        0.4 * proximity(c.blend, boardBest, boardMed);
    }
    candList.sort((a, b) => b.n - a.n);

    // Keep up to 2 words per root family so diverse inflections can't clog the top slice
    const rootSeen = new Map();
    const trimmed = [];
    for (let i = 0; i < candList.length; i++) {
      const c = candList[i];
      if (c.n <= 0) break;
      const prev = rootSeen.get(c.root) ?? 0;
      if (prev >= 2) continue;
      rootSeen.set(c.root, prev + 1);
      trimmed.push(c);
      if (trimmed.length >= 340) break;
    }

    return { boardBest, boardMed, candList: trimmed };
  }

  function buildDots(sub) {
    const M = sub.length;
    const dots = new Float32Array(M * M);
    for (let i = 0; i < M; i++) {
      dots[i * M + i] = 1;
      const bi = sub[i].pos * D;
      for (let j = i + 1; j < M; j++) {
        const bj = sub[j].pos * D;
        let s = 0;
        for (let d = 0; d < D; d++) s += vecs[bi + d] * vecs[bj + d];
        dots[i * M + j] = s;
        dots[j * M + i] = s;
      }
    }
    return dots;
  }

  function findTopTriplets(prompts, boardBest, candList, limit, topKeep) {
    const M = Math.min(limit, candList.length);
    if (M < 3) return [];
    const sub = candList.slice(0, M);
    const dots = buildDots(sub);
    const top = [];

    for (let i = 0; i < M - 2; i++) {
      const ci = sub[i];
      if (
        top.length >= topKeep &&
        100 * Math.cbrt(ci.n * sub[i + 1].n * sub[i + 2].n) <= top[top.length - 1].exactScore
      ) {
        break;
      }
      for (let j = i + 1; j < M - 1; j++) {
        const cj = sub[j];
        if (cj.root === ci.root) continue;
        const nij = ci.n * cj.n;
        if (
          top.length >= topKeep &&
          100 * Math.cbrt(nij * sub[j + 1].n) <= top[top.length - 1].exactScore
        ) {
          break;
        }
        const dij = dots[i * M + j];
        for (let k = j + 1; k < M; k++) {
          const ck = sub[k];
          if (ck.root === ci.root || ck.root === cj.root) continue;
          const sq = Math.cbrt(nij * ck.n);
          if (top.length >= topKeep && 100 * sq <= top[top.length - 1].exactScore) {
            break;
          }
          const area = triAreaFromDots(dij, dots[i * M + k], dots[j * M + k]);
          const disp = dispFromArea(area);
          const exactScore = 100 * sq * disp;
          if (top.length < topKeep || exactScore > top[top.length - 1].exactScore) {
            top.push({
              prompts,
              guesses: [ci.word, cj.word, ck.word],
              roots: [ci.root, cj.root, ck.root],
              exactScore,
              score: Math.round(exactScore),
              squishScore: Math.round(sq * 100),
              dispersionScore: Math.round(disp * 100),
              perPyramidSquish: [
                Math.round(ci.n * 100),
                Math.round(cj.n * 100),
                Math.round(ck.n * 100),
              ],
              area,
              boardBest,
            });
            top.sort((a, b) => b.exactScore - a.exactScore);
            if (top.length > topKeep) top.pop();
          }
        }
      }
    }
    return top;
  }

  function findExactBestTriplet(prompts, boardBest, candList) {
    let best = findTopTriplets(prompts, boardBest, candList, 100, 1)[0] ?? null;
    if (best && candList.length > 100) {
      const denom = Math.max(1e-6, candList[0].n * candList[1].n);
      const minN = Math.pow(best.exactScore / 100, 3) / denom;
      let cutoff = candList.findIndex((c) => c.n < minN);
      if (cutoff === -1) cutoff = candList.length;
      if (cutoff > 100) {
        const exact = findTopTriplets(prompts, boardBest, candList, cutoff, 1)[0];
        if (exact && exact.exactScore > best.exactScore) best = exact;
      }
    }
    return best;
  }

  function solveThreeRounds(puzzle) {
    const r1Prompts = puzzle.prompts;
    const r1Used = new Set(r1Prompts.map(rootOf));
    const r1Data = scoreCandidates(r1Prompts, r1Used);

    // Build diverse R1 beam:
    //  - top 30 high-scoring R1s (preferring distinct word pairs for exploration)
    //  - plus top 10 tight/high-squish conserved R1s (area 0.54..0.68)
    const r1TopRaw = findTopTriplets(r1Prompts, r1Data.boardBest, r1Data.candList, 110, 140);
    const r1Beam = [];
    const seenR1Key = new Set();
    const pairCount = new Map();

    for (const t of r1TopRaw) {
      const k = t.guesses.join("|");
      if (seenR1Key.has(k)) continue;
      const p01 = [t.guesses[0], t.guesses[1]].sort().join("|");
      const p02 = [t.guesses[0], t.guesses[2]].sort().join("|");
      const p12 = [t.guesses[1], t.guesses[2]].sort().join("|");
      // Always keep top 5 pure highest scorers; diversify the rest
      if (
        r1Beam.length >= 5 &&
        ((pairCount.get(p01) ?? 0) >= 2 ||
          (pairCount.get(p02) ?? 0) >= 2 ||
          (pairCount.get(p12) ?? 0) >= 2)
      ) {
        continue;
      }
      seenR1Key.add(k);
      pairCount.set(p01, (pairCount.get(p01) ?? 0) + 1);
      pairCount.set(p02, (pairCount.get(p02) ?? 0) + 1);
      pairCount.set(p12, (pairCount.get(p12) ?? 0) + 1);
      r1Beam.push({ ...t, conserved: false });
      if (r1Beam.length >= 30) break;
    }

    // Add 10 conserved (moderate-area, top-squish) R1 openers
    const tightSub = r1Data.candList.slice(0, 42);
    if (tightSub.length >= 3) {
      const tdots = buildDots(tightSub);
      const M = tightSub.length;
      const conservedCands = [];
      for (let i = 0; i < M - 2; i++) {
        for (let j = i + 1; j < M - 1; j++) {
          if (tightSub[i].root === tightSub[j].root) continue;
          const dij = tdots[i * M + j];
          for (let k = j + 1; k < M; k++) {
            if (tightSub[k].root === tightSub[i].root || tightSub[k].root === tightSub[j].root) continue;
            const area = triAreaFromDots(dij, tdots[i * M + k], tdots[j * M + k]);
            if (area < 0.54 || area > 0.68) continue;
            const sq = Math.cbrt(tightSub[i].n * tightSub[j].n * tightSub[k].n);
            const disp = dispFromArea(area);
            const exactScore = 100 * sq * disp;
            conservedCands.push({
              prompts: r1Prompts,
              guesses: [tightSub[i].word, tightSub[j].word, tightSub[k].word],
              roots: [tightSub[i].root, tightSub[j].root, tightSub[k].root],
              exactScore,
              score: Math.round(exactScore),
              squishScore: Math.round(sq * 100),
              dispersionScore: Math.round(disp * 100),
              perPyramidSquish: [
                Math.round(tightSub[i].n * 100),
                Math.round(tightSub[j].n * 100),
                Math.round(tightSub[k].n * 100),
              ],
              area,
              boardBest: r1Data.boardBest,
              conserved: true,
              rankMetric: sq * 100 - Math.abs(area - 0.62) * 40,
            });
          }
        }
      }
      conservedCands.sort((a, b) => b.rankMetric - a.rankMetric);
      let added = 0;
      for (const c of conservedCands) {
        const k = c.guesses.join("|");
        if (seenR1Key.has(k)) continue;
        seenR1Key.add(k);
        r1Beam.push(c);
        if (++added >= 10) break;
      }
    }

    // Expand R1 -> R2
    const r2States = [];
    for (const r1 of r1Beam) {
      const used2 = new Set([...r1Used, ...r1.roots]);
      const r2Data = scoreCandidates(r1.guesses, used2);
      const r2Top = findTopTriplets(r1.guesses, r2Data.boardBest, r2Data.candList, 75, 4);
      for (const r2 of r2Top) {
        r2States.push({
          r1,
          r2,
          used3: new Set([...used2, ...r2.roots]),
          sum12: r1.exactScore + r2.exactScore,
        });
      }
    }
    r2States.sort((a, b) => b.sum12 - a.sum12);

    const keptR2 = r2States.slice(0, 40);
    const conservedR2 = r2States.filter((s) => s.r1.conserved).slice(0, 8);
    const seenR2 = new Set(
      keptR2.map((s) => `${s.r1.guesses.join(",")}>${s.r2.guesses.join(",")}`)
    );
    for (const s of conservedR2) {
      const k = `${s.r1.guesses.join(",")}>${s.r2.guesses.join(",")}`;
      if (!seenR2.has(k)) {
        seenR2.add(k);
        keptR2.push(s);
      }
    }

    // Expand R2 -> exact R3
    let bestGame = null;
    for (const st of keptR2) {
      const r3Data = scoreCandidates(st.r2.guesses, st.used3);
      const r3 = findExactBestTriplet(st.r2.guesses, r3Data.boardBest, r3Data.candList);
      if (!r3) continue;
      const exactTotal = st.r1.exactScore + st.r2.exactScore + r3.exactScore;
      const totalScore = st.r1.score + st.r2.score + r3.score;
      if (!bestGame || exactTotal > bestGame.exactTotalScore) {
        const formatRound = (r) => ({
          prompts: r.prompts,
          guesses: r.guesses,
          exactScore: Number(r.exactScore.toFixed(2)),
          score: r.score,
          squishScore: r.squishScore,
          dispersionScore: r.dispersionScore,
          perPyramidSquish: r.perPyramidSquish,
          area: Number(r.area.toFixed(4)),
          boardBest: Number(r.boardBest.toFixed(4)),
        });
        bestGame = {
          puzzleId: puzzle.id,
          dayNumber: puzzle.dayNumber,
          prompts: puzzle.prompts,
          totalScore,
          exactTotalScore: Number(exactTotal.toFixed(2)),
          rounds: [formatRound(st.r1), formatRound(st.r2), formatRound(r3)],
          modelId: "numberbatch",
          scoringKey: SCORING_KEY,
        };
      }
    }
    return bestGame;
  }

  return { solveThreeRounds };
}

if (!isMainThread) {
  const space = loadCommonSpace();
  const solver = createSolver(space);
  const { puzzles } = workerData;
  const results = [];
  for (const p of puzzles) {
    const sol = solver.solveThreeRounds(p);
    if (sol) results.push(sol);
    parentPort.postMessage({ type: "progress", id: p.id, total: sol?.totalScore ?? 0 });
  }
  parentPort.postMessage({ type: "done", results });
} else {
  const args = process.argv.slice(2);
  const workersIdx = args.indexOf("--workers");
  const limitIdx = args.indexOf("--limit");
  const numWorkers =
    workersIdx !== -1
      ? Math.max(1, Number(args[workersIdx + 1]) || 1)
      : Math.min(8, Math.max(1, os.cpus().length - 1));

  const dailyData = JSON.parse(fs.readFileSync(PUZZLES_PATH, "utf8"));
  const allPuzzles = dailyData.puzzles;
  const limit =
    limitIdx !== -1
      ? Math.min(allPuzzles.length, Number(args[limitIdx + 1]) || allPuzzles.length)
      : allPuzzles.length;
  const targetPuzzles = allPuzzles.slice(0, limit);

  console.log(
    `Solving ${targetPuzzles.length} daily puzzles across ${numWorkers} worker threads (unconstrained 16.7k common singular noun pool)...`
  );
  const t0 = Date.now();

  // Shard puzzles round-robin across workers for balanced load
  const shards = Array.from({ length: numWorkers }, () => []);
  targetPuzzles.forEach((p, idx) => shards[idx % numWorkers].push(p));

  let completed = 0;
  const allSolutions = [];

  await Promise.all(
    shards
      .filter((s) => s.length > 0)
      .map(
        (shard) =>
          new Promise((resolve, reject) => {
            const w = new Worker(new URL(import.meta.url), {
              workerData: { puzzles: shard },
            });
            w.on("message", (msg) => {
              if (msg.type === "progress") {
                completed++;
                if (completed % 50 === 0 || completed === targetPuzzles.length) {
                  const sec = ((Date.now() - t0) / 1000).toFixed(1);
                  console.log(`  solved ${completed}/${targetPuzzles.length} (${sec}s)`);
                }
              } else if (msg.type === "done") {
                allSolutions.push(...msg.results);
              }
            });
            w.on("error", reject);
            w.on("exit", (code) => {
              if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
              else resolve();
            });
          })
      )
  );

  allSolutions.sort((a, b) => (a.dayNumber ?? 0) - (b.dayNumber ?? 0));

  const payload = {
    version: 1,
    modelId: "numberbatch",
    scoringKey: SCORING_KEY,
    generatedAt: new Date().toISOString(),
    count: allSolutions.length,
    solutions: allSolutions,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");

  const totals = allSolutions.map((s) => s.totalScore).sort((a, b) => a - b);
  const minT = totals[0];
  const medT = totals[Math.floor(totals.length / 2)];
  const maxT = totals[totals.length - 1];
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(`\nWrote ${allSolutions.length} 3-round solutions to ${OUT_PATH} in ${elapsed}s`);
  console.log(`3-Round Optimal Ceiling distribution -> min=${minT}, median=${medT}, max=${maxT} / 300`);
  console.log("\nFirst 10 solved daily puzzles:");
  for (const s of allSolutions.slice(0, 10)) {
    const [r1, r2, r3] = s.rounds;
    console.log(
      `  #${String(s.dayNumber).padStart(3)} [${s.prompts.join(", ")}] => ${s.totalScore} (${r1.score}+${r2.score}+${r3.score})`
    );
    console.log(
      `       R1 [${r1.guesses.join(", ")}] -> R2 [${r2.guesses.join(", ")}] -> R3 [${r3.guesses.join(", ")}]`
    );
  }
}
