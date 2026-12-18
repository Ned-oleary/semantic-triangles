#!/usr/bin/env node
/**
 * Generates a finite, Wordle-style bank of high-quality daily seed triads
 * using the Anchor-and-Fan + 3-Supersense + True-Bridge formula.
 *
 * Pipeline:
 *   1. Python extracts familiar, concrete, non-proper, noun-dominant English
 *      nouns + their WordNet supersenses from local WordNet + en_freq_full.txt.
 *   2. Node runs fast Float32Array Anchor-and-Fan search on Numberbatch 300D,
 *      enforcing:
 *        - 3 distinct WordNet supersenses ("a scene, not a synonym list")
 *        - Near-equilateral edges in Easy / Medium / Hard bands
 *        - True 3-way bridgeability (weakest-link bestMaxD & bridge count)
 *        - Neighborhood diversity (top15Spread) and reachable R1 score (optR1)
 *        - Global word-reuse cap + 10-day spacing across the calendar
 *
 * Writes: lib/embeddings/daily-puzzles.json
 * Usage:  node scripts/generate-puzzles.mjs [--count 365] [--seed 20261218]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const OUT_PATH = path.join(ROOT, "lib", "embeddings", "daily-puzzles.json");
const WORDNET_ZIP = "/home/ned/nltk_data/corpora/wordnet.zip";

const args = process.argv.slice(2);
const countIdx = args.indexOf("--count");
const seedIdx = args.indexOf("--seed");
const TARGET_COUNT = countIdx !== -1 ? Number(args[countIdx + 1]) || 365 : 365;
const RNG_SEED = seedIdx !== -1 ? Number(args[seedIdx + 1]) || 20261218 : 20261218;

// ---------------------------------------------------------------------------
// Step 1: Extract concrete familiar noun seed pool + WordNet supersenses
// ---------------------------------------------------------------------------
const pyMetaScript = `
import zipfile, os, re, json

data_dir = ${JSON.stringify(DATA_DIR)}
wn_zip = ${JSON.stringify(WORDNET_ZIP)}

# Frequency rank from everyday English subtitles corpus
freq_rank = {}
freq_path = os.path.join(data_dir, "sources", "en_freq_full.txt")
if os.path.exists(freq_path):
    rank = 0
    with open(freq_path, encoding="utf-8", errors="ignore") as f:
        for line in f:
            parts = line.split()
            if not parts:
                continue
            w = parts[0].lower()
            if w.isalpha() and w not in freq_rank:
                rank += 1
                freq_rank[w] = rank

zf = zipfile.ZipFile(wn_zip)
noun_senses = {}
for line in zf.read("wordnet/index.noun").decode("utf-8", errors="ignore").splitlines():
    if not line or line.startswith(" "):
        continue
    p = line.split()
    sc = int(p[2])
    noun_senses[p[0]] = (sc, p[-sc])

verb_senses = {}
adj_senses = {}
for pos_name, target in [("verb", verb_senses), ("adj", adj_senses)]:
    for line in zf.read(f"wordnet/index.{pos_name}").decode("utf-8", errors="ignore").splitlines():
        if not line or line.startswith(" "):
            continue
        p = line.split()
        target[p[0]] = int(p[2])

synset_info = {}
for line in zf.read("wordnet/data.noun").decode("utf-8", errors="ignore").splitlines():
    if not line or line.startswith(" "):
        continue
    head = line.split("|")[0].strip().split()
    offset = head[0]
    lexnum = int(head[1])
    w_cnt = int(head[3], 16)
    raw_lemmas = [head[4 + 2 * k] for k in range(w_cnt)]
    idx = 4 + 2 * w_cnt
    p_cnt = int(head[idx])
    idx += 1
    is_instance = False
    for _ in range(p_cnt):
        if head[idx] == "@i":
            is_instance = True
            break
        idx += 4
    synset_info[offset] = (lexnum, is_instance, raw_lemmas)

GOOD_LEX = {5, 6, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 27, 28}
LEX_NAMES = {
    5: "animal", 6: "artifact", 10: "communication", 11: "event",
    12: "feeling", 13: "food", 14: "group", 15: "location",
    17: "object", 18: "person", 19: "phenomenon", 20: "plant",
    27: "substance", 28: "time",
}

SEED_BLOCKLIST = {
    # Profanity / graphic / grim topics
    "fuck", "shit", "bitch", "cunt", "cock", "dick", "pussy", "asshole", "bastard",
    "whore", "slut", "nigger", "faggot", "retard", "porn", "nazi", "hitler", "rape",
    "rapist", "incest", "pedophile", "suicide", "genocide", "holocaust", "heroin",
    "cocaine", "meth", "fetus", "corpse", "autopsy", "cancer", "tumor", "leprosy",
    "syphilis", "diarrhea", "vomit", "feces", "urine", "semen", "penis", "vagina",
    "breast", "nipple", "buttock", "butt", "anus", "rectum", "crotch", "groin",
    "scrotum", "testicle", "orgasm", "condom", "dildo", "brothel", "prostitute",
    "hooker", "pimp", "fetish", "murder", "murderer", "killer", "assassin", "terrorist",
    "torture", "slaughter", "massacre", "hangover", "puke", "boob", "tit", "turd",
    "abortion", "genital", "erection", "ejaculation", "sex", "sexy", "nude", "naked",
    "drug", "addict", "overdose", "abuse", "racism", "racist", "slave", "slavery",
    "bomb", "gunman", "shootout", "corpse", "morgue", "cadaver", "bleed", "blood",
    # Overly generic / filler / calendar / pronoun-adjacent
    "thing", "stuff", "kind", "sort", "type", "part", "form", "case", "fact", "way",
    "place", "area", "point", "side", "line", "name", "word", "number", "level",
    "group", "system", "state", "issue", "problem", "matter", "result", "reason",
    "person", "people", "human", "someone", "anyone", "nobody", "nothing", "everything",
    "today", "tomorrow", "yesterday", "tonight", "monday", "tuesday", "wednesday",
    "thursday", "friday", "saturday", "sunday", "january", "february", "march",
    "april", "may", "june", "july", "august", "september", "october", "november",
    "december", "minute", "second", "moment", "hour", "week", "month", "year",
    "decade", "century", "morning", "evening", "afternoon", "night", "time", "date",
    "life", "death", "world", "earth", "hell", "damn", "crap", "heck", "dude",
    "guy", "bro", "babe", "dear", "folks", "man", "woman", "boy", "girl",
    "kid", "child", "baby", "parent", "mother", "father", "mom", "dad", "sister",
    "brother", "friend", "enemy", "boss", "chief", "sir", "madam", "lady", "lord",
    "god", "jesus", "christ", "allah", "bible", "quran", "satan", "devil",
    "color", "colour", "black", "white", "red", "blue", "green", "yellow", "brown",
    "gray", "grey", "pink", "purple", "orange", "left", "right", "front", "back",
    "top", "bottom", "middle", "center", "centre", "start", "end",
    "item", "object", "piece", "unit", "set", "list", "pair", "half", "quarter",
    "dozen", "hundred", "thousand", "million", "billion", "zero", "none", "self",
    "miss", "mister", "wife", "husband", "son", "daughter", "uncle", "aunt", "cousin",
    "mr", "mrs", "ms", "dr", "st", "ok", "okay", "yeah", "yes", "no", "hey", "hello",
    "goodbye", "bye", "thanks", "please", "sorry", "pardon", "excuse",
}

ABSTRACT_SUF = re.compile(r"(tion|sion|ment|ness|ity|ism|ance|ence|ship|hood|ing|age|able|ible|ology|graphy)$")

rules = {}
with open(os.path.join(data_dir, "word-rules.tsv"), encoding="utf-8") as f:
    for line in f:
        w, st, sing, rt = line.rstrip("\\n").split("\\t")
        rules[w] = (st, rt)

seeds = {}
with open(os.path.join(data_dir, "numberbatch-vocab.tsv"), encoding="utf-8") as f:
    for line in f:
        w, fl_str = line.split("\\t")
        fl = int(fl_str)
        if not (fl & 1):
            continue
        st, rt = rules.get(w, ("N", w))
        if st != "N":
            continue
        fr = freq_rank.get(w, 999999)
        ns = noun_senses.get(w)
        if (
            fr <= 15000
            and ns is not None
            and 4 <= len(w) <= 10
            and w not in SEED_BLOCKLIST
            and not ABSTRACT_SUF.search(w)
        ):
            sc_n, primary_off = ns
            sc_v = verb_senses.get(w, 0)
            sc_a = adj_senses.get(w, 0)
            if sc_n >= sc_v and sc_n >= sc_a:
                sinfo = synset_info.get(primary_off)
                if sinfo:
                    lexnum, is_inst, raw_lemmas = sinfo
                    is_lower_lemma = any(lm == w for lm in raw_lemmas)
                    if not is_inst and is_lower_lemma and lexnum in GOOD_LEX:
                        seeds[w] = [LEX_NAMES[lexnum], fr]

print(json.dumps(seeds))
`;

const seedMeta = JSON.parse(
  execFileSync("python3", ["-c", pyMetaScript], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  })
);

// ---------------------------------------------------------------------------
// Step 2: Load Numberbatch 300D & word rules into flat Float32Arrays
// ---------------------------------------------------------------------------
const rules = new Map();
for (const line of fs.readFileSync(path.join(DATA_DIR, "word-rules.tsv"), "utf8").split(/\r?\n/)) {
  if (!line) continue;
  const [w, status, singular, rootKey] = line.split("\t");
  rules.set(w, { status, singular, rootKey });
}

const buf = fs.readFileSync(path.join(DATA_DIR, "numberbatch.bin"));
const D = buf.readUInt32LE(8);
const rb = 4 + D;

const commonIndices = [];
const vocabWords = [];
let vIdx = 0;
for (const line of fs.readFileSync(path.join(DATA_DIR, "numberbatch-vocab.tsv"), "utf8").split(/\r?\n/)) {
  if (!line) continue;
  const [w, fl] = line.split("\t");
  vocabWords.push(w);
  const r = rules.get(w);
  if ((Number(fl) & 1) && (!r || r.status === "N")) {
    commonIndices.push(vIdx);
  }
  vIdx++;
}

const N = commonIndices.length;
const vecs = new Float32Array(N * D);
const cWords = new Array(N);
const cRoots = new Array(N);
const wordToPos = new Map();
const seedPool = []; // { pos, word, root, lex, freqRank }

for (let k = 0; k < N; k++) {
  const wi = commonIndices[k];
  const w = vocabWords[wi];
  const root = rules.get(w)?.rootKey ?? w;
  cWords[k] = w;
  cRoots[k] = root;
  wordToPos.set(w, k);

  const off = 16 + wi * rb;
  const sc = buf.readFloatLE(off) / 127;
  const base = k * D;
  for (let d = 0; d < D; d++) {
    vecs[base + d] = buf.readInt8(off + 4 + d) * sc;
  }

  const sm = seedMeta[w];
  if (sm) {
    seedPool.push({ pos: k, word: w, root, lex: sm[0], freqRank: sm[1] });
  }
}

console.log(
  `Loaded ${N.toLocaleString()} common valid singular nouns; concrete familiar seed pool = ${seedPool.length.toLocaleString()} nouns`
);

// ---------------------------------------------------------------------------
// Step 3: Fast geometry & scoring helpers (exact match with lib/scoring.ts)
// ---------------------------------------------------------------------------
function dotPos(a, b) {
  const ba = a * D;
  const bb = b * D;
  let s = 0;
  for (let d = 0; d < D; d++) s += vecs[ba + d] * vecs[bb + d];
  return s;
}

function distPos(a, b) {
  return Math.sqrt(Math.max(0, 2 - 2 * dotPos(a, b)));
}

function triArea(dab, dac, dbc) {
  const uu = Math.max(0, 2 - 2 * dab);
  const vv = Math.max(0, 2 - 2 * dac);
  const uv = 1 - dab - dac + dbc;
  return 0.5 * Math.sqrt(Math.max(0, uu * vv - uv * uv));
}

function prox(rawV, bestV, medV) {
  const span = Math.max(0.05, medV - bestV);
  const t = Math.max(0, Math.min(1, (medV - rawV) / span));
  return Math.pow(t, 1.25);
}

function dispFromArea(area) {
  const t = Math.max(0, Math.min(1, (area - 0.44) / (0.73 * 1.06 - 0.44)));
  return Math.pow(t, 1.25);
}

const scratchBlends = new Float32Array(N);

function evaluateCandidate(a, b, c) {
  const ba = a * D;
  const bb = b * D;
  const bc = c * D;
  const ra = cRoots[a];
  const rbRoot = cRoots[b];
  const rc = cRoots[c];

  let cNormSq = 0;
  for (let d = 0; d < D; d++) {
    const cd = (vecs[ba + d] + vecs[bb + d] + vecs[bc + d]) / 3;
    cNormSq += cd * cd;
  }

  let count = 0;
  const cands = [];
  for (let k = 0; k < N; k++) {
    const rk = cRoots[k];
    if (rk === ra || rk === rbRoot || rk === rc) continue;
    const bk = k * D;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let d = 0; d < D; d++) {
      const q = vecs[bk + d];
      s0 += q * vecs[ba + d];
      s1 += q * vecs[bb + d];
      s2 += q * vecs[bc + d];
    }
    const minDot = s0 < s1 ? (s0 < s2 ? s0 : s2) : s1 < s2 ? s1 : s2;
    const maxD = Math.sqrt(Math.max(0, 2 - 2 * minDot));
    const centD = Math.sqrt(Math.max(0, 1 + cNormSq - 2 * ((s0 + s1 + s2) / 3)));
    const blend = 0.5 * centD + 0.5 * maxD;
    scratchBlends[count++] = blend;
    if (blend <= 1.24 || maxD <= 1.30) {
      cands.push({ k, rk, blend, maxD });
    }
  }

  const sorted = new Float32Array(scratchBlends.subarray(0, count));
  sorted.sort();
  const boardBest = sorted[2];
  const boardMed = sorted[Math.floor(count * 0.5)];

  // True 3-way bridge metrics (unique by root)
  cands.sort((x, y) => x.maxD - y.maxD);
  const seenR = new Set();
  const uniqByMax = [];
  for (const x of cands) {
    if (seenR.has(x.rk)) continue;
    seenR.add(x.rk);
    uniqByMax.push(x);
  }
  if (uniqByMax.length < 5) return null;
  const bestMaxD = uniqByMax[2].maxD;
  let bridges = 0;
  for (const x of uniqByMax) {
    if (x.maxD <= 1.28) bridges++;
    else break;
  }

  // Top-55 distinct-root candidates by squish score for optR1 & diversity
  cands.sort((x, y) => x.blend - y.blend);
  const seenR2 = new Set();
  const scored = [];
  for (const x of cands) {
    if (seenR2.has(x.rk)) continue;
    seenR2.add(x.rk);
    const n = 0.6 * prox(x.blend, 0.96, 1.33) + 0.4 * prox(x.blend, boardBest, boardMed);
    scored.push({ k: x.k, n });
    if (scored.length >= 55) break;
  }
  if (scored.length < 15) return null;

  const M = scored.length;
  const dotsM = new Float32Array(M * M);
  for (let i = 0; i < M; i++) {
    dotsM[i * M + i] = 1;
    for (let j = i + 1; j < M; j++) {
      const d = dotPos(scored[i].k, scored[j].k);
      dotsM[i * M + j] = d;
      dotsM[j * M + i] = d;
    }
  }

  const K15 = Math.min(15, M);
  let ps = 0;
  let pc = 0;
  for (let i = 0; i < K15; i++) {
    for (let j = i + 1; j < K15; j++) {
      ps += Math.sqrt(Math.max(0, 2 - 2 * dotsM[i * M + j]));
      pc++;
    }
  }
  const top15Spread = ps / Math.max(1, pc);

  let optR1 = 0;
  for (let i = 0; i < M - 2; i++) {
    const ni = scored[i].n;
    if (100 * Math.cbrt(ni * scored[i + 1].n * scored[i + 2].n) <= optR1) break;
    for (let j = i + 1; j < M - 1; j++) {
      const nij = ni * scored[j].n;
      if (100 * Math.cbrt(nij * scored[j + 1].n) <= optR1) break;
      const dij = dotsM[i * M + j];
      for (let k = j + 1; k < M; k++) {
        const sq = Math.cbrt(nij * scored[k].n);
        if (100 * sq <= optR1) break;
        const ar = triArea(dij, dotsM[i * M + k], dotsM[j * M + k]);
        const sc = 100 * sq * dispFromArea(ar);
        if (sc > optR1) optR1 = sc;
      }
    }
  }

  return {
    boardBest: Number(boardBest.toFixed(4)),
    bestMaxD: Number(bestMaxD.toFixed(4)),
    bridges,
    top15Spread: Number(top15Spread.toFixed(3)),
    optR1: Number(optR1.toFixed(1)),
    sampleBridges: uniqByMax.slice(0, 4).map((x) => cWords[x.k]),
  };
}

// ---------------------------------------------------------------------------
// Step 4: Deterministic Anchor-and-Fan across Easy / Medium / Hard bands
// ---------------------------------------------------------------------------
let prng = RNG_SEED >>> 0;
function rand() {
  prng = (Math.imul(prng, 1664525) + 1013904223) >>> 0;
  return prng / 4294967296;
}
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

const easyQuota = Math.round(TARGET_COUNT * 0.30);
const medQuota = Math.round(TARGET_COUNT * 0.45);
const hardQuota = TARGET_COUNT - easyQuota - medQuota;

const BANDS = [
  { id: "easy",   minE: 1.00, maxE: 1.22, maxRatio: 1.18, maxBestMaxD: 1.22, minBridges: 12, minOptR1: 58.0, minDiv: 1.06, quota: easyQuota },
  { id: "medium", minE: 1.14, maxE: 1.31, maxRatio: 1.16, maxBestMaxD: 1.26, minBridges: 5,  minOptR1: 58.0, minDiv: 1.10, quota: medQuota },
  { id: "hard",   minE: 1.23, maxE: 1.36, maxRatio: 1.14, maxBestMaxD: 1.29, minBridges: 2,  minOptR1: 57.0, minDiv: 1.12, quota: hardQuota },
];

// Hand-curated Week 1 flagship openers (always verified against the live Numberbatch space)
const FLAGSHIPS = [
  { prompts: ["ocean", "ship", "whale"], difficulty: "easy" },
  { prompts: ["castle", "sword", "dragon"], difficulty: "easy" },
  { prompts: ["volcano", "storm", "mountain"], difficulty: "medium" },
  { prompts: ["honey", "orchard", "summer"], difficulty: "medium" },
  { prompts: ["moon", "melody", "owl"], difficulty: "hard" },
];

const MAX_WORD_USES = 3;
const wordUses = new Map();
const seenTriads = new Set();
const byBand = { easy: [], medium: [], hard: [] };

for (const fl of FLAGSHIPS) {
  const [w1, w2, w3] = fl.prompts;
  const p1 = wordToPos.get(w1);
  const p2 = wordToPos.get(w2);
  const p3 = wordToPos.get(w3);
  if (p1 === undefined || p2 === undefined || p3 === undefined) continue;
  const ev = evaluateCandidate(p1, p2, p3);
  if (!ev) continue;
  const key = [...fl.prompts].sort().join("|");
  seenTriads.add(key);
  fl.prompts.forEach((w) => wordUses.set(w, (wordUses.get(w) ?? 0) + 1));
  byBand[fl.difficulty].push({
    prompts: fl.prompts,
    difficulty: fl.difficulty,
    metrics: ev,
    flagship: true,
  });
}

const S = seedPool.length;
const hubOrder = Array.from({ length: S }, (_, i) => i);

for (let pass = 0; pass < 4; pass++) {
  if (BANDS.every((b) => byBand[b.id].length >= b.quota)) break;
  shuffle(hubOrder);
  for (const hi of hubOrder) {
    const needed = BANDS.filter((b) => byBand[b.id].length < b.quota);
    if (needed.length === 0) break;

    const hub = seedPool[hi];
    const nbrs = [];
    for (let j = 0; j < S; j++) {
      if (j === hi) continue;
      const cand = seedPool[j];
      if (cand.root === hub.root) continue;
      if ((wordUses.get(cand.word) ?? 0) >= MAX_WORD_USES) continue;
      const d = distPos(hub.pos, cand.pos);
      if (d >= 0.80 && d <= 1.22) nbrs.push(cand);
    }
    if (nbrs.length < 9) continue;

    const band = needed[Math.floor(rand() * needed.length)];
    let picked = null;
    for (let t = 0; t < 100; t++) {
      const a = nbrs[Math.floor(rand() * nbrs.length)];
      const b = nbrs[Math.floor(rand() * nbrs.length)];
      const c = nbrs[Math.floor(rand() * nbrs.length)];
      if (a === b || b === c || a === c) continue;
      if (a.lex === b.lex || b.lex === c.lex || a.lex === c.lex) continue;
      if (a.root === b.root || b.root === c.root || a.root === c.root) continue;
      const key = [a.word, b.word, c.word].sort().join("|");
      if (seenTriads.has(key)) continue;
      const e = [distPos(a.pos, b.pos), distPos(a.pos, c.pos), distPos(b.pos, c.pos)].sort((x, y) => x - y);
      if (e[0] < band.minE || e[2] > band.maxE) continue;
      if (e[2] / Math.max(0.01, e[0]) > band.maxRatio) continue;
      picked = { a, b, c, key };
      break;
    }
    if (!picked) continue;

    const ev = evaluateCandidate(picked.a.pos, picked.b.pos, picked.c.pos);
    if (!ev) continue;
    if (
      ev.bestMaxD > band.maxBestMaxD ||
      ev.bridges < band.minBridges ||
      ev.optR1 < band.minOptR1 ||
      ev.top15Spread < band.minDiv
    ) {
      continue;
    }

    seenTriads.add(picked.key);
    const ordered = [picked.a.word, picked.b.word, picked.c.word];
    shuffle(ordered);
    ordered.forEach((w) => wordUses.set(w, (wordUses.get(w) ?? 0) + 1));
    byBand[band.id].push({
      prompts: ordered,
      difficulty: band.id,
      metrics: ev,
      flagship: false,
    });
  }
}

console.log(
  `Generated per band -> easy: ${byBand.easy.length}, medium: ${byBand.medium.length}, hard: ${byBand.hard.length}`
);

// ---------------------------------------------------------------------------
// Step 5: Interleave into a Wordle-style daily calendar with 10-day spacing
// ---------------------------------------------------------------------------
const flagshipsOut = [];
const pools = { easy: [], medium: [], hard: [] };
for (const diff of ["easy", "medium", "hard"]) {
  for (const item of byBand[diff]) {
    if (item.flagship) flagshipsOut.push(item);
    else pools[diff].push(item);
  }
  shuffle(pools[diff]);
}
const flagshipOrder = FLAGSHIPS.map((f) => f.prompts.join("|"));
flagshipsOut.sort((x, y) => flagshipOrder.indexOf(x.prompts.join("|")) - flagshipOrder.indexOf(y.prompts.join("|")));

const weeklyCadence = ["easy", "medium", "medium", "easy", "medium", "hard", "hard"];
const ordered = [...flagshipsOut];
let step = 0;

while (ordered.length < TARGET_COUNT) {
  const want = weeklyCadence[step % weeklyCadence.length];
  step++;
  let pool = pools[want];
  if (pool.length === 0) {
    pool = pools.medium.length ? pools.medium : pools.easy.length ? pools.easy : pools.hard;
    if (pool.length === 0) break;
  }

  const recentWords = new Set();
  for (const prev of ordered.slice(-12)) {
    prev.prompts.forEach((w) => recentWords.add(w));
  }

  let pickIdx = 0;
  for (let i = 0; i < pool.length; i++) {
    if (!pool[i].prompts.some((w) => recentWords.has(w))) {
      pickIdx = i;
      break;
    }
  }
  ordered.push(pool.splice(pickIdx, 1)[0]);
}

const payload = {
  version: 1,
  epochDate: "2026-11-19",
  count: ordered.length,
  puzzles: ordered.map((item, i) => ({
    id: `daily-${String(i + 1).padStart(3, "0")}`,
    dayNumber: i + 1,
    title: `Triad #${i + 1}`,
    difficulty: item.difficulty,
    prompts: item.prompts,
    optR1: item.metrics.optR1,
    bestMaxD: item.metrics.bestMaxD,
    bridges: item.metrics.bridges,
  })),
};

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");

console.log(`Wrote ${payload.count} daily puzzles to ${OUT_PATH}`);
console.log("\nFirst 25 daily puzzles:");
for (const p of payload.puzzles.slice(0, 25)) {
  console.log(
    `  #${String(p.dayNumber).padStart(3)} [${p.difficulty.padEnd(6)}] [${p.prompts.join(", ")}]`.padEnd(50) +
      `optR1=${p.optR1.toFixed(1).padStart(4)}  bestMaxD=${p.bestMaxD.toFixed(2)}  bridges=${String(p.bridges).padStart(3)}`
  );
}

if (args.includes("--solve")) {
  console.log("\nRunning 3-round beam-search solver (--solve)...");
  execFileSync("node", [path.join(import.meta.dirname, "solve-puzzles.mjs")], {
    stdio: "inherit",
  });
}
