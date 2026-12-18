#!/usr/bin/env node
/**
 * Idempotently seeds Supabase Postgres (`public.puzzles` + `public.puzzle_solutions`)
 * from lib/embeddings/daily-puzzles.json and lib/embeddings/daily-solutions.json.
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local
 * (or the process environment).
 *
 * Usage: npm run db:seed
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV_PATH = path.join(ROOT, ".env.local");
const PUZZLES_PATH = path.join(ROOT, "lib", "embeddings", "daily-puzzles.json");
const SOLUTIONS_PATH = path.join(ROOT, "lib", "embeddings", "daily-solutions.json");

// Lightweight .env.local loader (does not overwrite already-set env vars)
if (fs.existsSync(ENV_PATH)) {
  const raw = fs.readFileSync(ENV_PATH, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local (or environment)."
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DAY_MS = 86_400_000;

async function upsertInBatches(table, rows, onConflict, batchSize = 100) {
  let total = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const { error } = await supabase
      .from(table)
      .upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`Upsert failed on ${table} (batch ${i}): ${error.message}`);
    }
    total += chunk.length;
  }
  return total;
}

const puzzlesFile = JSON.parse(fs.readFileSync(PUZZLES_PATH, "utf8"));
const epochMs = Date.parse(`${puzzlesFile.epochDate}T00:00:00Z`);

const puzzleRows = puzzlesFile.puzzles.map((p) => ({
  id: p.id,
  day_number: p.dayNumber,
  publish_date: new Date(epochMs + (p.dayNumber - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10),
  title: p.title,
  difficulty: p.difficulty,
  prompts: p.prompts,
  opt_r1: p.optR1 ?? null,
  best_max_d: p.bestMaxD ?? null,
  bridges: p.bridges ?? null,
}));

// Two-pass upsert avoids transient UNIQUE(publish_date) collisions when shifting epochDate
// while preserving existing primary keys (so game_submissions FKs remain intact).
const tempDateRows = puzzleRows.map((row) => ({
  ...row,
  publish_date: new Date(
    Date.parse(`${row.publish_date}T00:00:00Z`) + 36500 * DAY_MS
  )
    .toISOString()
    .slice(0, 10),
}));
await upsertInBatches("puzzles", tempDateRows, "id");
const seededPuzzles = await upsertInBatches("puzzles", puzzleRows, "id");
console.log(`Seeded ${seededPuzzles} puzzles into public.puzzles`);

if (fs.existsSync(SOLUTIONS_PATH)) {
  const solutionsFile = JSON.parse(fs.readFileSync(SOLUTIONS_PATH, "utf8"));
  const solutionRows = solutionsFile.solutions.map((s) => ({
    puzzle_id: s.puzzleId,
    model_id: s.modelId ?? solutionsFile.modelId ?? "numberbatch",
    scoring_key: s.scoringKey ?? solutionsFile.scoringKey,
    total_score: s.totalScore,
    exact_total_score: s.exactTotalScore,
    rounds: s.rounds,
    generated_at: solutionsFile.generatedAt ?? new Date().toISOString(),
  }));

  const seededSolutions = await upsertInBatches(
    "puzzle_solutions",
    solutionRows,
    "puzzle_id,model_id,scoring_key"
  );
  console.log(
    `Seeded ${seededSolutions} 3-round solutions into public.puzzle_solutions`
  );
} else {
  console.log("Skipping puzzle_solutions (lib/embeddings/daily-solutions.json not found).");
}
