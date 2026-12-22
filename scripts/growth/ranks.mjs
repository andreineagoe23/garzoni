#!/usr/bin/env node
// Weekly App Store rank check (growth plan 2.6). Run on Mondays:
//   pnpm growth:ranks            # print and append to docs/analytics/store-ranks.csv
//   pnpm growth:ranks --dry-run  # print only
//
// Rank is the app's position in the iTunes Search API results (max 200), the same
// proxy the 2026-10 and 2026-11 audits used: good for direction, not an exact store
// rank. Empty rank = not in the top 200. Also records the rating count per country.
// Google Play has no public search API, so Play ranks are not tracked here.

import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const APP_ID = 6761790801;
const BUNDLE_ID = "app.garzoni.mobile";
const CSV = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../docs/analytics/store-ranks.csv",
);

const KEYWORDS = {
  gb: [
    "finance learning",
    "money lessons",
    "financial literacy",
    "learn finance",
    "budgeting lessons",
    "investing lessons",
  ],
  us: ["financial literacy", "finance learning", "money lessons"],
  ro: ["educatie financiara", "finante personale", "lectii bani"],
};

// The Search API allows roughly 20 calls a minute.
const PAUSE_MS = 3500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function rank(country, term) {
  const url = new URL("https://itunes.apple.com/search");
  url.search = new URLSearchParams({
    term,
    country,
    entity: "software",
    limit: "200",
  }).toString();
  const { results = [] } = await getJson(url);
  const i = results.findIndex((r) => r.trackId === APP_ID);
  return i === -1 ? "" : String(i + 1);
}

async function ratings(country) {
  const { results = [] } = await getJson(
    `https://itunes.apple.com/lookup?bundleId=${BUNDLE_ID}&country=${country}`,
  );
  return String(results[0]?.userRatingCount ?? 0);
}

const dryRun = process.argv.includes("--dry-run");
const date = new Date().toISOString().slice(0, 10);
const rows = [];

for (const [country, terms] of Object.entries(KEYWORDS)) {
  rows.push([date, country, "ratings", "", await ratings(country)]);
  for (const term of terms) {
    await sleep(PAUSE_MS);
    rows.push([date, country, "rank", term, await rank(country, term)]);
  }
}

for (const [, country, metric, term, value] of rows) {
  const label = metric === "ratings" ? "ratings" : term;
  console.log(`${country}  ${label.padEnd(22)} ${value || "-"}`);
}

if (!dryRun) {
  if (!existsSync(CSV)) writeFileSync(CSV, "date,country,metric,keyword,value\n");
  appendFileSync(CSV, rows.map((r) => r.join(",")).join("\n") + "\n");
  console.log(`\nAppended ${rows.length} rows to ${CSV}`);
}
