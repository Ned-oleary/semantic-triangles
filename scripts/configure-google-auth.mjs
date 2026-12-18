#!/usr/bin/env node
/**
 * Configures Google OIDC + OAuth redirect URLs on your Supabase project
 * via the Supabase Management API.
 *
 * Reads from .env.local (or environment):
 *   - SUPABASE_ACCESS_TOKEN
 *   - NEXT_PUBLIC_SUPABASE_URL (used to extract project ref)
 *   - GOOGLE_OAUTH_CLIENT_ID     (optional: enables Google provider when paired with secret)
 *   - GOOGLE_OAUTH_CLIENT_SECRET (optional)
 *
 * Usage:
 *   npm run auth:google -- --site https://your-app.vercel.app
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV_PATH = path.join(ROOT, ".env.local");
const API_BASE = "https://api.supabase.com/v1";

function loadEnv(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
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

const fileEnv = loadEnv(ENV_PATH);
const env = (k) => process.env[k]?.trim() || fileEnv.get(k)?.trim() || "";

const token = env("SUPABASE_ACCESS_TOKEN");
const url = env("NEXT_PUBLIC_SUPABASE_URL");
const refMatch = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/i);
const ref = refMatch?.[1];

if (!token || !ref) {
  console.error(
    "Missing SUPABASE_ACCESS_TOKEN or NEXT_PUBLIC_SUPABASE_URL in .env.local."
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const readArg = (flag) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : "";
};

const siteArg = readArg("--site").replace(/\/$/, "");
const clientId = readArg("--client-id") || env("GOOGLE_OAUTH_CLIENT_ID");
const clientSecret =
  readArg("--client-secret") || env("GOOGLE_OAUTH_CLIENT_SECRET");

async function api(endpoint, options = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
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
    throw new Error(`Supabase API ${endpoint} (${res.status}): ${text}`);
  }
  return json;
}

const current = await api(`/projects/${ref}/config/auth`);
const existingAllow = String(current.uri_allow_list ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const desiredRedirects = [
  "http://localhost:3000/auth/callback",
  "https://*.vercel.app/auth/callback",
];
if (siteArg) {
  desiredRedirects.push(`${siteArg}/auth/callback`);
}

const mergedAllow = Array.from(new Set([...existingAllow, ...desiredRedirects]));
const patch = {
  uri_allow_list: mergedAllow.join(","),
};

if (siteArg) {
  patch.site_url = siteArg;
}

if (clientId && clientSecret) {
  patch.external_google_enabled = true;
  patch.external_google_client_id = clientId;
  patch.external_google_secret = clientSecret;
}

const updated = await api(`/projects/${ref}/config/auth`, {
  method: "PATCH",
  body: JSON.stringify(patch),
});

console.log(`Updated Supabase Auth config for project ${ref}:`);
console.log(`  site_url:                ${updated.site_url}`);
console.log(`  uri_allow_list:          ${updated.uri_allow_list}`);
console.log(`  external_google_enabled: ${updated.external_google_enabled}`);
if (!updated.external_google_enabled) {
  console.log(
    `\nGoogle provider is not enabled yet. Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET`
  );
  console.log(
    `from Google Cloud Console (Authorized Redirect URI: https://${ref}.supabase.co/auth/v1/callback)`
  );
  console.log(`and re-run: npm run auth:google`);
}
