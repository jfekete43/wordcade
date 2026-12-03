#!/usr/bin/env node
/*
 * The Stakes board as a picture, for posting.
 *
 *   node tools/stakes-top.mjs > board.json
 *   node tools/build-stakes-card.mjs --data=board.json
 *   node tools/build-stakes-card.mjs --data=- --top=5 --out=/tmp/card.png
 *
 * 1200x675, which is 16:9 - the ratio X shows in a timeline without cropping
 * it. The link-unfurl card (build-og-card.mjs) is 1200x630 and is a different
 * job: that one is fetched by scrapers and has to sell the game to somebody
 * who has never heard of it. This one is posted deliberately, to people who
 * already play, about where they stand.
 *
 * NO CREDENTIALS AND NO NETWORK. It draws what it is handed, so it can be run
 * anywhere, and the half that needs the keys (stakes-top.mjs) can be run where
 * the keys are. It also means the thing being drawn can be read before it is
 * published, which matters for a picture of other people's names.
 *
 * It will not invent a board. There is no sample data in here and no default
 * for --data: an image of a leaderboard is read as a record of one, and a
 * placeholder that escaped into a post would be a fabricated claim about real
 * players. Hand it real rows or it writes nothing.
 *
 * Every colour comes out of index.html, for the reason build-og-card.mjs
 * records at length: a card holding its own copy of the palette is how the
 * last one ended up a cyan-and-magenta picture of a page that had gone to
 * paper. The trophies are the game's own place badges, lifted the same way -
 * a card drawn with different medals to the ones on the board it is a picture
 * of is a card of a different game.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = fs.readFileSync(path.join(REPO, "index.html"), "utf8").replace(/\r\n/g, "\n");

const args = process.argv.slice(2);
const val = (f, d = null) => { const a = args.find((x) => x.startsWith(f + "=")); return a ? a.slice(f.length + 1) : d; };
const unknown = args.filter((a) => !/^--(data=.*|top=.*|out=.*|title=.*|as-of=.*)$/.test(a));
if (unknown.length) { console.error("unknown argument(s): " + unknown.join(" ")); process.exit(1); }

const DATA = val("--data");
if (!DATA) {
  console.error("--data=<file> is required (or --data=- to read stdin).");
  console.error("Get it with:  node tools/stakes-top.mjs > board.json");
  process.exit(1);
}
const TOP = Number(val("--top", "10"));
if (!Number.isInteger(TOP) || TOP < 1 || TOP > 10) { console.error("--top must be 1..10"); process.exit(1); }

let parsed;
try {
  parsed = JSON.parse(DATA === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(DATA, "utf8"));
} catch (e) {
  console.error(`could not read ${DATA === "-" ? "stdin" : DATA}: ${e.message}`);
  process.exit(1);
}
// Accepts either stakes-top.mjs's object or a bare array, so a hand-written
// list is as easy to draw as a fetched one.
const board = Array.isArray(parsed) ? "all" : String(parsed.board || "all");
const all = Array.isArray(parsed) ? parsed : parsed.rows;
if (!Array.isArray(all) || !all.length) { console.error("no rows in the data"); process.exit(1); }
for (const [i, r] of all.entries()) {
  if (!r || typeof r.name !== "string" || !r.name.trim() || !Number.isFinite(Number(r.score))) {
    console.error(`row ${i + 1} needs a name and a score: ${JSON.stringify(r)}`);
    process.exit(1);
  }
}
/*
 * `when` is optional but wanted. The All-Time board is the one board in the
 * game that carries a stamp, and index.html says why: "128,400 from last
 * October and one from this morning are different claims." A picture of that
 * board without its dates is a weaker claim than the board itself.
 */
const ROWS = all.slice(0, TOP).map((r, i) => ({
  rank: i + 1, name: r.name.trim(), score: Number(r.score),
  when: r.when ? String(r.when).trim() : "",
}));
// Out of order would be a wrong board rather than an ugly one.
for (let i = 1; i < ROWS.length; i++) {
  if (ROWS[i].score > ROWS[i - 1].score) {
    console.error(`the rows are not in descending order: #${i} ${ROWS[i - 1].score} then #${i + 1} ${ROWS[i].score}`);
    process.exit(1);
  }
}

const TITLE = val("--title") || (board === "week" ? "This Week's Best" : "All-Time Best Runs");
/*
 * Dated, unlike the milestone card - and for the same reasoning, applied to a
 * different thing. That card is undated because thanks do not have a shelf
 * life. A leaderboard is nothing but a shelf life: it is a claim about a
 * moment, and one posted without its moment is the thing people quote back at
 * you in March. --as-of=none drops it if that is ever wanted.
 */
const AS_OF = val("--as-of") || new Date().toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
const OUT = val("--out") || path.join(REPO, `stakes-top-${ROWS.length}.png`);

const C = (name) => {
  // Sliced to :root first. There is a :root.dark palette as well, and a
  // whole-file search finding the light value is an accident of source order
  // - put the dark block higher and every image here turns dark.
  const root = SRC.slice(SRC.indexOf(":root {"), SRC.indexOf("}", SRC.indexOf(":root {")));
  const m = root.match(new RegExp("--c-" + name + ":\\s*(#[0-9a-fA-F]{3,8})\\s*;"));
  if (!m) throw new Error("could not read --c-" + name + " out of index.html");
  return m[1];
};
const BADGE = (which) => {
  const m = SRC.match(new RegExp(which + ": `(<svg[\\s\\S]*?</svg>)`"));
  if (!m) throw new Error("could not read the " + which + " badge out of index.html");
  // The ids inside are shared across the three (bg/bs/bb plus their filters)
  // and are unique only because the game renders one at a time. Three of them
  // in one document would all resolve to whichever defs came first, so each
  // gets its own namespace.
  return m[1].replace(/(id="|url\(#)([a-z]+)/g, `$1${which}-$2`);
};

/*
 * The layout, sized from the row count rather than guessed at.
 *
 * Ten rows and five rows are not the same card with a different number of
 * lines: at ten, every vertical measurement has to give something up, and at
 * five there is room to let it breathe. The first version used one set of
 * numbers with a couple of ternaries in the CSS and overflowed 675px by 8px
 * at each end - which the guard at the bottom caught, and which is what that
 * guard is for.
 */
const L = ROWS.length > 8
  ? { row: 40, gap: 5, name: 22, h1: 34, headGap: 18, subGap: 12, footGap: 14, badge: 20, when: 14, scoreW: 150 }
  : { row: 56, gap: 8, name: 27, h1: 40, headGap: 26, subGap: 22, footGap: 20, badge: 22, when: 16, scoreW: 180 };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MARK = "LEXATHON".split("");
const badges = [BADGE("gold"), BADGE("silver"), BADGE("bronze")];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap');
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1200px; height: 675px; }
  body {
    background: ${C("page")};
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: ${C("ink")};
    display: flex; align-items: center; justify-content: center;
  }
  .stage { width: 1060px; }
  .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: ${L.headGap}px; }
  .wm { display: flex; gap: 5px; }
  .wm i {
    width: 34px; height: 34px; border-radius: 6px; background: ${C("raised")};
    border: 1px solid ${C("line-2")}; box-shadow: 0 2px 0 ${C("line-2")};
    font-style: normal; font-weight: 800; font-size: 19px; color: ${C("sprint")};
    display: flex; align-items: center; justify-content: center;
  }
  .mode {
    font-size: 15px; font-weight: 800; letter-spacing: 2.5px; text-transform: uppercase;
    color: ${C("on-accent")}; background: ${C("endless")};
    padding: 9px 18px; border-radius: 999px;
  }
  h1 { font-size: ${L.h1}px; font-weight: 800; margin: 0 0 4px; letter-spacing: -0.5px; }
  .sub { font-size: 17px; color: ${C("ink-4")}; margin: 0 0 ${L.subGap}px; }
  .rows { display: flex; flex-direction: column; gap: ${L.gap}px; }
  .row {
    display: flex; align-items: center; gap: 18px;
    background: ${C("panel")}; border: 1px solid ${C("line")}; border-radius: 10px;
    padding: 0 22px; height: ${L.row}px;
  }
  .row.top { border-color: ${C("line-2")}; }
  .rank {
    width: 44px; flex: none; font-weight: 800; font-size: 20px;
    color: ${C("ink-6")}; display: flex; align-items: center; gap: 7px;
  }
  .row.top .rank { color: ${C("ink-3")}; }
  .rank svg { width: ${L.badge}px; height: ${L.badge}px; flex: none; }
  .name {
    flex: 1; min-width: 0; font-weight: 600; font-size: ${L.name}px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .when {
    flex: none; font-size: ${L.when}px; color: ${C("ink-6")};
    font-variant-numeric: tabular-nums; margin-right: 18px;
  }
  .score {
    /* Fixed width and right-aligned. Left to size themselves, 3,850 and 710
       are different widths, so the date column ahead of them crept left and
       right by row - a ragged edge down a board that is a list of numbers. */
    flex: none; width: ${L.scoreW}px; text-align: right;
    font-weight: 800; font-size: ${L.name}px;
    color: ${C("endless")}; font-variant-numeric: tabular-nums;
  }
  .score em { font-style: normal; font-size: 14px; font-weight: 600; color: ${C("ink-5")}; margin-left: 6px; }
  .foot {
    display: flex; align-items: center; justify-content: space-between;
    margin-top: ${L.footGap}px; font-size: 16px; color: ${C("ink-5")};
  }
  .foot b { color: ${C("ink-3")}; font-weight: 700; }
</style></head><body><div class="stage">
  <div class="head">
    <div class="wm">${MARK.map((ch) => `<i>${ch}</i>`).join("")}</div>
    <div class="mode">Stakes</div>
  </div>
  <h1>${esc(TITLE)}</h1>
  <p class="sub">Top ${ROWS.length} &middot; bank your points before a word takes them back</p>
  <div class="rows">
    ${ROWS.map((r) => `<div class="row${r.rank <= 3 ? " top" : ""}">
      <div class="rank">${r.rank <= 3 ? badges[r.rank - 1] : ""}${r.rank}</div>
      <div class="name">${esc(r.name)}</div>
      <div class="when">${esc(r.when)}</div>
      <div class="score">${r.score.toLocaleString("en-US")}<em>pts</em></div>
    </div>`).join("")}
  </div>
  <div class="foot">
    <span>Play free at <b>lexathon.gg</b></span>
    <span>${AS_OF === "none" ? "Think you can beat it?" : `Standings as of ${esc(AS_OF)}`}</span>
  </div>
</div></body></html>`;

// playwright exports chromium as a named export when it resolves as ESM and
// hangs it off `default` when it comes through the CJS interop, and which one
// you get depends on where it was found. Both shapes, rather than the one
// that happened to work on the machine this was written on.
const mod = await import("playwright").catch(() => import("/opt/node-tools/node_modules/playwright/index.js"));
const { chromium } = mod.chromium ? mod : (mod.default || {});
if (!chromium) { console.error("could not load playwright - is it installed?"); process.exit(1); }
const launch = {};
if (fs.existsSync("/opt/pw-browsers/chromium")) launch.executablePath = "/opt/pw-browsers/chromium";
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 2 });
await page.setContent(html, { waitUntil: "networkidle" });

/*
 * The stage is measured, not the page. A card that has quietly outgrown
 * 675px crops its own last row, and a leaderboard missing its tenth place is
 * worse than no leaderboard - so it refuses to write rather than shipping a
 * board that is wrong about who is on it.
 */
const fits = await page.evaluate(() => {
  const r = document.querySelector(".stage").getBoundingClientRect();
  const rows = [...document.querySelectorAll(".row")];
  const last = rows[rows.length - 1].getBoundingClientRect();
  const clipped = rows.filter((el) => {
    const n = el.querySelector(".name");
    return n.scrollWidth > n.clientWidth + 1;
  }).map((el) => el.querySelector(".name").textContent);
  return {
    top: Math.round(r.top), bottom: Math.round(675 - r.bottom),
    left: Math.round(r.left), right: Math.round(1200 - r.right),
    lastRowBottom: Math.round(675 - last.bottom), clipped,
  };
});
const MARGIN = 14;
const tight = Object.entries(fits)
  .filter(([k, v]) => k !== "clipped" && v < MARGIN)
  .map(([k, v]) => `${k} ${v}px`);
if (tight.length) {
  console.error(`the card has no room left: ${tight.join(", ")}`);
  console.error(`Nothing is written - ${ROWS.length} rows need more space than this layout has. Try --top=5.`);
  await browser.close();
  process.exit(1);
}
// A truncated handle on a card is a different player's name.
if (fits.clipped.length) {
  console.error(`these names do not fit and would be cut off: ${fits.clipped.join(", ")}`);
  console.error("Nothing is written.");
  await browser.close();
  process.exit(1);
}

await page.screenshot({ path: OUT });
await browser.close();
const kb = Math.round(fs.statSync(OUT).size / 1024);
console.log(`wrote ${path.basename(OUT)} (1200x675 @2x, ${kb} KB) - ${TITLE}, top ${ROWS.length}`);
