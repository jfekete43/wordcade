#!/usr/bin/env node
/*
 * The current Stakes board, as JSON. Prints; writes nothing.
 *
 *   node tools/stakes-top.mjs
 *   node tools/stakes-top.mjs --board=week --top=10
 *
 * Split from build-stakes-card.mjs for the reason daily-board.mjs is split
 * from build-week-wins.mjs, and because the two halves need opposite things:
 * this one needs credentials and no browser, the card needs a browser and no
 * credentials. Keeping them apart means the board can be read on a machine
 * that has the keys and drawn on one that has Chromium, which is the normal
 * case here - the keys live in Cloud Shell.
 *
 * The queries are the ones the game's own Hall of Fame runs, so what comes
 * out is what a player sees rather than a second opinion about it:
 *
 *   all   orderBy bestRunScore desc                     "All-Time Best Runs"
 *   week  periodBestKey == this week, periodBestScore   "This Week's Best"
 *
 * Reads /users only, and only the three fields a board row needs.
 */
import path from "path";
import { fileURLToPath } from "url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const val = (f, d = null) => { const a = args.find((x) => x.startsWith(f + "=")); return a ? a.slice(f.length + 1) : d; };
const unknown = args.filter((a) => !/^--(board=.*|top=.*)$/.test(a));
if (unknown.length) { console.error("unknown argument(s): " + unknown.join(" ")); process.exit(1); }

const BOARD = val("--board", "all");
if (!["all", "week"].includes(BOARD)) { console.error('--board must be "all" or "week"'); process.exit(1); }
const TOP = Number(val("--top", "10"));
if (!Number.isInteger(TOP) || TOP < 1 || TOP > 50) { console.error("--top must be 1..50"); process.exit(1); }

/*
 * The week key, lifted from index.html rather than reimplemented.
 *
 * A second copy of a window function is what put the Marathon digest a week
 * out, and the repair tool exists because a second copy of the mode rule
 * disagreed with the first. This is the same shape of mistake waiting to
 * happen, so the rule is read from the page that owns it.
 */
async function weekKey() {
  const fs = await import("fs");
  const src = fs.readFileSync(path.join(REPO, "index.html"), "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/function periodKeyFor\(d\) \{\n[\s\S]*?\n        \}/);
  if (!m) throw new Error("could not find periodKeyFor in index.html");
  const helpers = ["etParts", "getTodayDateStr", "shiftDateStr"]
    .map((n) => (src.match(new RegExp(`function ${n}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n        \\}`)) || [""])[0])
    .filter(Boolean).join("\n");
  // eslint-disable-next-line no-new-func
  return new Function(`${helpers}\n${m[0]}\nreturn periodKeyFor(new Date());`)();
}

const { initializeApp, applicationDefault, getApps } = await import("firebase-admin/app");
const { getFirestore } = await import("firebase-admin/firestore");
if (!getApps().length) initializeApp({ credential: applicationDefault() });
const db = getFirestore();

let q = db.collection("users");
let field = "bestRunScore";
if (BOARD === "week") {
  field = "periodBestScore";
  q = q.where("periodBestKey", "==", await weekKey());
}
const snap = await q.orderBy(field, "desc").limit(TOP).get();

const rows = snap.docs.map((d) => {
  const u = d.data();
  // The All-Time board carries bestRunAt; This Week's deliberately does not
  // (every row on it is from this week by construction), so `when` comes out
  // empty there and the card simply has no date column.
  const ts = BOARD === "all" && u.bestRunAt && typeof u.bestRunAt.toDate === "function"
    ? u.bestRunAt.toDate() : null;
  return {
    name: String(u.username || "").trim(),
    score: Number(u[field]) || 0,
    when: ts ? `${ts.getMonth() + 1}/${ts.getDate()}/${ts.getFullYear()}` : "",
  };
// A player with no handle yet would render as a blank row. Dropped rather
// than drawn, and reported below, so the card never ships with a gap in it.
}).filter((r) => r.name && r.score > 0);

const dropped = snap.docs.length - rows.length;
if (dropped) console.error(`note: skipped ${dropped} row(s) with no handle or no score`);
if (!rows.length) { console.error("the board is empty - nothing to draw"); process.exit(1); }

console.log(JSON.stringify({ board: BOARD, rows }, null, 2));
