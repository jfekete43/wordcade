#!/usr/bin/env node
/*
 * Rebuilds wordStats/aggregate from every run that has ever been recorded.
 *
 *   node tools/backfill-word-stats.mjs --dry-run
 *   node tools/backfill-word-stats.mjs
 *
 * Why it exists: the nightly aggregator used to record three numbers per word
 * - plays, the SUM of guesses across them, and misses. A sum cannot be taken
 * apart again. 2+4 and 3+3 are both six, so "how many people solved this in
 * three" was not answerable from what was stored, and the word table wants
 * exactly that.
 *
 * The aggregator records the distribution now, but only for runs it folds
 * from here on, which would leave every word with a play count far larger
 * than its own breakdown explains. The fix is possible only because /runs is
 * append-only - nothing in the project deletes a run - so the whole history
 * can be read back and the aggregate rebuilt from the evidence that produced
 * it in the first place.
 *
 * ONE COPY OF THE RULE. foldRunWordLog is lifted out of functions/index.js
 * rather than reimplemented here. A second copy of a fold rule is exactly
 * what put repair-stakes-bests.mjs in the repo, and a backfill that disagrees
 * with the function it is repairing is worse than no backfill: it would look
 * authoritative and be wrong.
 *
 * Rebuilds from scratch rather than topping up, so running it twice is the
 * same as running it once.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const unknown = args.filter((a) => !/^--(dry-run|verbose)$/.test(a));
if (unknown.length) { console.error("unknown argument(s): " + unknown.join(" ")); process.exit(1); }
const DRY = args.includes("--dry-run");
const VERBOSE = args.includes("--verbose");

// ---- the rule, lifted ------------------------------------------------------
const SRC = fs.readFileSync(path.join(REPO, "functions/index.js"), "utf8");
const grab = (re) => {
  const m = SRC.match(re);
  if (!m) throw new Error("could not lift " + re + " out of functions/index.js");
  return m[0];
};
const foldSrc = grab(/function foldRunWordLog\(run, words\) \{\n[\s\S]*?\n\}/);
const { targetWords } = JSON.parse(fs.readFileSync(path.join(REPO, "functions/words.json"), "utf8"));
// eslint-disable-next-line no-new-func
const foldRunWordLog = new Function("DAILY_TARGET_SET", `${foldSrc}\nreturn foldRunWordLog;`)(
  new Set(targetWords.map((w) => w.toUpperCase())),
);

// ---- read every run --------------------------------------------------------
const { initializeApp, applicationDefault, getApps } = await import("firebase-admin/app");
const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
if (!getApps().length) initializeApp({ credential: applicationDefault() });
const db = getFirestore();

const PAGE = 2000;
const words = {};
let cursor = null, seen = 0, counted = 0, rejected = 0, withLog = 0, latest = null;

for (;;) {
  let q = db.collection("runs").orderBy("timestamp", "asc").limit(PAGE);
  if (cursor) q = q.startAfter(cursor);
  const snap = await q.get();
  if (snap.empty) break;

  for (const doc of snap.docs) {
    const run = doc.data();
    if (run.timestamp) latest = run.timestamp;
    if (Array.isArray(run.wordLog) && run.wordLog.length) withLog++;
    const tally = foldRunWordLog(run, words);
    counted += tally.counted;
    rejected += tally.rejected;
  }
  seen += snap.size;
  cursor = snap.docs[snap.docs.length - 1];
  process.stderr.write(`\r  ${seen} runs read, ${Object.keys(words).length} words known...`);
  if (snap.size < PAGE) break;
}
process.stderr.write("\n");

if (!seen) { console.error("no runs found - nothing to rebuild"); process.exit(1); }

// ---- check it before writing it -------------------------------------------
/*
 * p === sum(d) + f is the whole point of the rebuild, so it is checked rather
 * than assumed. A word that fails it means the fold and this script disagree
 * about what a play is, and writing that over a working aggregate would
 * replace a table that is merely incomplete with one that is wrong.
 */
const broken = [];
for (const [w, s] of Object.entries(words)) {
  const sum = (s.d || []).reduce((a, b) => a + b, 0);
  if (sum + s.f !== s.p) broken.push(`${w}: ${sum} solved + ${s.f} missed != ${s.p} plays`);
}
if (broken.length) {
  console.error(`REFUSING TO WRITE - ${broken.length} word(s) do not add up:`);
  for (const b of broken.slice(0, 10)) console.error("  " + b);
  process.exit(1);
}

const total = Object.values(words).reduce((a, s) => a + s.p, 0);
const solved = Object.values(words).reduce((a, s) => a + (s.d || []).reduce((x, y) => x + y, 0), 0);
const missed = Object.values(words).reduce((a, s) => a + s.f, 0);
const dist = [0, 1, 2, 3, 4].map((i) => Object.values(words).reduce((a, s) => a + ((s.d || [])[i] || 0), 0));

console.log(`runs read            ${seen} (${withLog} carried a word log)`);
console.log(`samples counted      ${counted}, rejected ${rejected}`);
console.log(`words with data      ${Object.keys(words).length} of ${targetWords.length}`);
console.log(`plays                ${total}  (${solved} solved, ${missed} missed)`);
console.log(`solved in 1..5       ${dist.join(" / ")}`);
if (VERBOSE) {
  const rows = Object.entries(words).sort((a, b) => b[1].p - a[1].p).slice(0, 15);
  console.log("\nmost played:");
  for (const [w, s] of rows) {
    console.log(`  ${w}  ${String(s.p).padStart(4)} plays  avg ${(s.g / s.p).toFixed(2)}  d ${s.d.join("/")}  f ${s.f}`);
  }
}

if (DRY) { console.log("\n--dry-run: nothing written"); process.exit(0); }

await db.collection("wordStats").doc("aggregate").set({
  words,
  lastProcessed: latest,
  updatedAt: FieldValue.serverTimestamp(),
// Not merged. A merge would leave behind any word that is in the stored map
// and not in this rebuild, which is precisely the stale data being replaced.
}, { merge: false });
console.log("\nwrote wordStats/aggregate");
