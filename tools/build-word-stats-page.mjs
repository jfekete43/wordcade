#!/usr/bin/env node
/*
 * Builds word-stats.html from the wordStats aggregate.
 *
 *   node tools/build-word-stats-page.mjs
 *   node tools/build-word-stats-page.mjs --data=fixture.json --out=/tmp/p.html
 *
 * Reads and writes; every decision about what the page says lives in
 * word-stats-render.mjs, which is pure and testable. Same split as
 * build-gauntlet-archive.mjs and gauntlet-archive-render.mjs.
 *
 * --data takes { words: { WORD: {p,g,f,d} } } instead of reading Firestore,
 * so the page can be built and looked at without credentials.
 *
 * The page is committed to the repo and served by GitHub Pages, rather than
 * fetched from Firestore by the browser. Three reasons: the aggregate only
 * changes once a day, so a read per visitor would be billed for nothing; the
 * table is the one thing on the site nobody else has, and a crawler has to
 * see it in the markup for that to be worth anything; and it keeps the
 * Firestore rules shut, which is the better default for a collection with no
 * reason to be public.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { wordRow, checkRows, legacyRows, borrowFurniture, renderWordStatsPage } from "./word-stats-render.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const val = (f, d = null) => { const a = args.find((x) => x.startsWith(f + "=")); return a ? a.slice(f.length + 1) : d; };
const unknown = args.filter((a) => !/^--(data=.*|out=.*|donor=.*)$/.test(a));
if (unknown.length) { console.error("unknown argument(s): " + unknown.join(" ")); process.exit(1); }

const OUT = val("--out") || path.join(REPO, "word-stats.html");
const DONOR = val("--donor") || path.join(REPO, "strategy.html");

// Every answer word, in order, so the page is the whole list and not just
// the words that happen to have been played.
const { targetWords } = JSON.parse(fs.readFileSync(path.join(REPO, "functions/words.json"), "utf8"));
const WORDS = [...targetWords].map((w) => w.toUpperCase()).sort();

let stats = {};
let asOf = new Date();
const dataArg = val("--data");
if (dataArg) {
  const parsed = JSON.parse(fs.readFileSync(dataArg, "utf8"));
  stats = parsed.words || parsed;
} else {
  const { initializeApp, applicationDefault, getApps } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  if (!getApps().length) initializeApp({ credential: applicationDefault() });
  const snap = await getFirestore().collection("wordStats").doc("aggregate").get();
  if (!snap.exists) { console.error("wordStats/aggregate does not exist yet - nothing to publish"); process.exit(1); }
  stats = snap.data().words || {};
  const u = snap.data().updatedAt;
  if (u && typeof u.toDate === "function") asOf = u.toDate();
}

const rows = WORDS.map((w) => wordRow(w, stats[w]));

/*
 * Refuses to publish a table whose rows do not add up. The page would render
 * perfectly well with a word claiming forty plays and thirty outcomes; it
 * would just be quietly wrong, on the one page whose entire value is that
 * the numbers are real.
 */
/*
 * Not yet migrated is not broken.
 *
 * Until the backfill has run once, every word in the aggregate has plays and
 * no distribution, and publishing that would be a table of zeroes claiming
 * nobody has ever solved anything. So it publishes nothing and says why -
 * and exits 0, because a scheduled job that fails every night over a
 * one-time migration teaches everyone to ignore the alert.
 *
 * ::warning:: so it is visible in the run summary rather than buried in a
 * log nobody opens; GitHub only reads that on its own runner.
 */
const legacy = legacyRows(rows);
if (legacy.length) {
  const msg = `${legacy.length} word(s) were counted before the per-guess distribution existed, `
    + "so the table would be wrong. Run: node tools/backfill-word-stats.mjs";
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Word library not rebuilt::${msg}`);
  console.error(msg);
  console.error("Nothing written. This is the expected state until the backfill has run once.");
  process.exit(0);
}

const broken = checkRows(rows);
if (broken.length) {
  console.error(`REFUSING TO WRITE - ${broken.length} word(s) do not add up:`);
  for (const b of broken.slice(0, 10)) console.error("  " + b);
  console.error("Run tools/backfill-word-stats.mjs to rebuild the aggregate from /runs.");
  process.exit(1);
}

// A word in the stats that is no longer an answer is not an error - the list
// moved under it - but it silently vanishes from the page, so it is said out
// loud rather than left for someone to notice a total not matching.
const orphans = Object.keys(stats).filter((w) => !WORDS.includes(w));
if (orphans.length) {
  console.error(`note: ${orphans.length} word(s) have stats but are no longer answers, so are not listed`
    + ` (${orphans.slice(0, 6).join(", ")}${orphans.length > 6 ? ", ..." : ""})`);
}

const html = renderWordStatsPage({
  rows,
  furniture: borrowFurniture(fs.readFileSync(DONOR, "utf8")),
  updated: asOf.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" }),
  totalWords: WORDS.length,
});

// LF, like every other hand-written page at the repo root
// (tests/line-endings.test.mjs).
fs.writeFileSync(OUT, html.replace(/\r\n/g, "\n"));
const played = rows.filter((r) => r.plays).length;
const kb = Math.round(fs.statSync(OUT).size / 1024);
console.log(`wrote ${path.basename(OUT)} (${kb} KB) - ${WORDS.length} words, ${played} with data`);

/*
 * The sitemap entry is added HERE rather than committed ahead of time, so
 * the URL cannot be listed before the page it points at exists. A sitemap
 * that advertises a 404 is worse for the thing this page is partly for than
 * not being listed at all.
 *
 * Only when writing the real page: --out somewhere else is a preview.
 */
if (OUT === path.join(REPO, "word-stats.html")) {
  const SITEMAP = path.join(REPO, "sitemap.xml");
  const LOC = "https://lexathon.gg/word-stats.html";
  let xml = fs.readFileSync(SITEMAP, "utf8");
  if (!xml.includes(LOC)) {
    // Daily, because the numbers move every night, and below the pages that
    // explain the game to somebody who has not played it.
    const entry = `  <url>\n    <loc>${LOC}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
    xml = xml.replace("</urlset>", entry + "</urlset>");
    fs.writeFileSync(SITEMAP, xml);
    console.log("added word-stats.html to sitemap.xml");
  }
}
