#!/usr/bin/env node
/**
 * One-shot Supabase provisioning & setup via the Supabase Management API.
 *
 * Given a single SUPABASE_ACCESS_TOKEN (`sbp_...`) in .env.local or env:
 *   1. Finds or creates a Supabase project (default: "tupple")
 *   2. Waits until Postgres & API gateway are ACTIVE_HEALTHY
 *   3. Runs supabase/migrations/001_initial_schema.sql via the Management API
 *   4. Fetches Project URL + Publishable/Anon key + Service Role key and writes
 *      them to .env.local (mode 600, preserving existing keys like OPENAI_API_KEY)
 *   5. Seeds all 365 daily puzzles + 365 precomputed 3-round solutions
 *
 * Usage: npm run db:setup [-- --name tupple --region us-west-1 --ref existingRef]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV_PATH = path.join(ROOT, ".env.local");
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
const API_BASE = "https://api.supabase.com/v1";

function loadEnvFile(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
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
    if (key) map.set(key, val);
  }
  return map;
}

function upsertEnvKeys(filePath, updates) {
  const existingLines = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8").split(/\r?\n/)
    : [];
  const remaining = new Map(Object.entries(updates));
  const nextLines = existingLines.map((line) => {
    const eq = line.indexOf("=");
    if (eq === -1 || line.trim().startsWith("#")) return line;
    const key = line.slice(0, eq).trim();
    if (remaining.has(key)) {
      const val = remaining.get(key);
      remaining.delete(key);
      return `${key}=${val}`;
    }
    return line;
  });

  // Drop trailing empty lines before appending new keys
  while (nextLines.length > 0 && nextLines[nextLines.length - 1] === "") {
    nextLines.pop();
  }
  for (const [key, val] of remaining.entries()) {
    nextLines.push(`${key}=${val}`);
  }
  fs.writeFileSync(filePath, nextLines.join("\n") + "\n", { mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

const fileEnv = loadEnvFile(ENV_PATH);
const accessToken =
  process.env.SUPABASE_ACCESS_TOKEN?.trim() ||
  fileEnv.get("SUPABASE_ACCESS_TOKEN")?.trim();

if (!accessToken) {
  console.error(
    "Missing SUPABASE_ACCESS_TOKEN. Create one at https://supabase.com/dashboard/account/tokens and add it to .env.local."
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const readArg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const projectName = readArg("--name", "tupple");
const region = readArg("--region", "us-west-1");
const requestedRef = readArg("--ref", null);

async function api(endpoint, options = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const detail =
      typeof json === "object" && json !== null && "message" in json
        ? json.message
        : text;
    throw new Error(`Supabase API ${endpoint} failed (${res.status}): ${detail}`);
  }
  return json;
}

// 1. Find existing project first (avoids requiring organizations_read if project already exists)
console.log("Checking Supabase projects...");
const projects = await api("/projects");

let project = requestedRef
  ? projects.find((p) => p.id === requestedRef)
  : projects.find(
      (p) =>
        p.name.toLowerCase() === projectName.toLowerCase() &&
        p.status !== "REMOVED"
    );

// If there is only a single active project visible to a project-scoped token, use it!
if (!project && !requestedRef) {
  const active = projects.filter((p) => p.status !== "REMOVED");
  if (active.length === 1) {
    project = active[0];
  }
}

if (project) {
  console.log(
    `Found existing Supabase project "${project.name}" (ref: ${project.id}, region: ${project.region}, status: ${project.status})`
  );
} else {
  const orgs = await api("/organizations");
  if (!Array.isArray(orgs) || orgs.length === 0) {
    throw new Error(
      "No Supabase organizations found for this access token. Create an org in the Supabase dashboard first."
    );
  }
  const org = orgs[0];
  const dbPass = crypto.randomBytes(24).toString("base64url");
  console.log(
    `Creating Supabase project "${projectName}" in org "${org.name}" (region: ${region})...`
  );
  project = await api("/projects", {
    method: "POST",
    body: JSON.stringify({
      name: projectName,
      organization_id: org.id,
      region,
      db_pass: dbPass,
    }),
  });
  console.log(`Created project ref: ${project.id} (waiting for database to become healthy...)`);
}

// 2. Poll until ACTIVE_HEALTHY
const ref = project.id;
const pollStart = Date.now();
while (project.status !== "ACTIVE_HEALTHY") {
  if (Date.now() - pollStart > 5 * 60 * 1000) {
    throw new Error(`Timed out waiting for project ${ref} (status: ${project.status})`);
  }
  await new Promise((r) => setTimeout(r, 4000));
  project = await api(`/projects/${ref}`);
  console.log(`  project status: ${project.status} (${Math.round((Date.now() - pollStart) / 1000)}s)`);
}

// 3. Fetch API keys
console.log("Fetching project API keys...");
const apiKeys = await api(`/projects/${ref}/api-keys?reveal=true`);
const pubEntry =
  apiKeys.find((k) => k.type === "publishable" && k.api_key) ??
  apiKeys.find((k) => k.name === "anon" && k.api_key);
const secretEntry =
  apiKeys.find((k) => k.type === "secret" && k.api_key) ??
  apiKeys.find((k) => k.name === "service_role" && k.api_key);

if (!pubEntry?.api_key || !secretEntry?.api_key) {
  throw new Error(
    `Could not locate publishable/anon and secret/service_role keys for project ${ref}.`
  );
}

const projectUrl = `https://${ref}.supabase.co`;
upsertEnvKeys(ENV_PATH, {
  NEXT_PUBLIC_SUPABASE_URL: projectUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pubEntry.api_key,
  SUPABASE_SERVICE_ROLE_KEY: secretEntry.api_key,
});
console.log(`Updated ${ENV_PATH} (chmod 600) with URL + publishable & service keys.`);

// 4. Run all SQL migrations in order via Management API
const migrationFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
for (const file of migrationFiles) {
  console.log(`Applying supabase/migrations/${file}...`);
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
  await api(`/projects/${ref}/database/query`, {
    method: "POST",
    body: JSON.stringify({ query: sql }),
  });
}
console.log("All schema migrations applied cleanly.");

// Give PostgREST a moment to finish reloading the new schema cache
await new Promise((r) => setTimeout(r, 2500));

// 5. Seed all 365 puzzles + 365 optimal solutions
console.log("Seeding 365 daily puzzles and 3-round solutions...");
execFileSync("node", [path.join(import.meta.dirname, "seed-supabase.mjs")], {
  stdio: "inherit",
});

console.log(`\nAll set! Supabase project "${project.name}" (${projectUrl}) is live and seeded.`);
