/*
 * The Stakes board card, and the things it must refuse to draw.
 *
 * An image of a leaderboard is read as a record of one. Nobody checks a
 * posted PNG against the live board - that is the whole point of posting it -
 * so every way this tool could quietly produce a board that is WRONG about
 * who is on it matters more than how it looks:
 *
 *   - invented rows. There is no sample data in the tool and no default for
 *     --data, because a placeholder that escaped into a post would be a
 *     fabricated claim about real players.
 *   - rows out of order, which is a different board rather than an ugly one.
 *   - a name too long for its row, which renders as a different player.
 *   - a layout that has outgrown 675px and crops its own last place.
 *
 * Each of those exits non-zero and writes nothing. That is what is checked
 * here: the tool is run for real, against real argument lists, and the
 * filesystem is asked whether anything appeared.
 *
 * Needs Playwright for the one card it actually draws; the refusals never
 * reach the browser.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
const REPO = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f);

const t = [];
const ck = (ok, name, detail = '') => t.push([!!ok, name, detail]);

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stakes-card-'));
const CARD = REPO('tools/build-stakes-card.mjs');

const ROWS = [
  { name: 'ELERUMMY', score: 3850, when: '12/2/2026' },
  { name: 'JOEBLACK', score: 3490, when: '12/3/2026' },
  { name: 'Cress_8277', score: 1350, when: '11/11/2026' },
  { name: 'JOEMAMMA', score: 1110, when: '9/9/2026' },
  { name: 'GUEST_KLIS', score: 710, when: '8/1/2026' },
  { name: 'BLACKTAR', score: 610, when: '9/4/2026' },
  { name: 'Frank_8638', score: 470, when: '11/5/2026' },
  { name: 'G_Since_2200', score: 380, when: '10/20/2026' },
  { name: 'SODA', score: 380, when: '8/2/2026' },
  { name: 'D_NOBLE_8124', score: 320, when: '10/29/2026' },
];

const write = (name, rows) => {
  const p = path.join(TMP, name + '.json');
  fs.writeFileSync(p, JSON.stringify({ board: 'all', rows }));
  return p;
};
// Runs it for real and reports how it exited plus whether a file appeared.
const run = (args, outName) => {
  const out = path.join(TMP, outName + '.png');
  let code = 0, err = '';
  try {
    execFileSync('node', [CARD, ...args, `--out=${out}`], { encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    code = e.status == null ? -1 : e.status;
    err = String(e.stderr || '');
  }
  return { code, err, wrote: fs.existsSync(out), out };
};

// ---- 1. the real board draws ----------------------------------------------
{
  const r = run([`--data=${write('ten', ROWS)}`], 'ten');
  ck(r.code === 0, 'ten rows draw', r.err.slice(0, 160));
  ck(r.wrote, 'and a file appears');
  if (r.wrote) {
    const kb = fs.statSync(r.out).size / 1024;
    ck(kb > 30, 'that is actually an image rather than an empty file', `${Math.round(kb)} KB`);
    // 1200x675 is the 16:9 X shows without cropping, at 2x for a retina
    // timeline. Read out of the PNG header rather than taken on trust.
    const buf = fs.readFileSync(r.out);
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    ck(w === 2400 && h === 1350, 'at 1200x675, rendered 2x', `${w}x${h}`);
  }
  // Ten fit, so the fallback to five is a choice rather than a workaround.
  const five = run([`--data=${write('ten2', ROWS)}`, '--top=5'], 'five');
  ck(five.code === 0 && five.wrote, 'and so do five', five.err.slice(0, 160));
}

// ---- 2. what it refuses ----------------------------------------------------
{
  // No data at all. The tool carries no sample board on purpose.
  const bare = run([], 'bare');
  ck(bare.code !== 0 && !bare.wrote, 'with no --data it writes nothing', bare.err.slice(0, 80));
  ck(/--data/.test(bare.err) && /stakes-top/.test(bare.err),
     '...and says where a real board comes from', bare.err.slice(0, 120));
  const src = fs.readFileSync(CARD, 'utf8');
  ck(!/EXAMPLE|PLAYER_ONE|Alice|Bob/.test(src),
     'and the tool carries no placeholder names that could escape into a post');

  // Out of order: a different board, not a worse-looking one.
  const jumbled = [ROWS[1], ROWS[0], ...ROWS.slice(2)];
  const j = run([`--data=${write('jumbled', jumbled)}`], 'jumbled');
  ck(j.code !== 0 && !j.wrote, 'rows out of descending order are refused', j.err.slice(0, 120));

  // A tie is not out of order. SODA and G_Since_2200 are both on 380, which
  // is the real board - rejecting that would reject the truth.
  const tie = run([`--data=${write('tie', ROWS)}`], 'tie');
  ck(tie.code === 0 && tie.wrote, 'but equal scores are fine, because the real board has them');

  // A row missing the things a row is.
  for (const [label, bad] of [
    ['no name', [{ score: 100 }, ...ROWS.slice(1)]],
    ['a blank name', [{ name: '   ', score: 100 }, ...ROWS.slice(1)]],
    ['no score', [{ name: 'SOMEONE' }, ...ROWS.slice(1)]],
    ['a score that is not a number', [{ name: 'SOMEONE', score: 'lots' }, ...ROWS.slice(1)]],
  ]) {
    const r = run([`--data=${write('bad', bad)}`], 'bad');
    ck(r.code !== 0 && !r.wrote, `a row with ${label} is refused`, r.err.slice(0, 90));
  }

  // An empty board.
  const empty = run([`--data=${write('empty', [])}`], 'empty');
  ck(empty.code !== 0 && !empty.wrote, 'an empty board is refused', empty.err.slice(0, 90));

  // A name too long for its row would render as a different player's handle.
  const longName = [{ name: 'A'.repeat(60), score: 9999, when: '1/1/2026' }, ...ROWS.slice(1)];
  const l = run([`--data=${write('long', longName)}`], 'long');
  ck(l.code !== 0 && !l.wrote, 'a name that would be cut off is refused', l.err.slice(0, 120));
  ck(/do not fit|cut off/.test(l.err), '...and says so rather than failing obscurely', l.err.slice(0, 120));
}

// ---- 3. it is a picture of THIS game ---------------------------------------
{
  const src = fs.readFileSync(CARD, 'utf8');
  // The palette and the trophies both come out of index.html. A card holding
  // its own copy of either is how the last one ended up a cyan-and-magenta
  // picture of a page that had gone to paper.
  ck(/index\.html/.test(src), 'the card reads the page for its palette');
  ck(/--c-" \+ name/.test(src), '...out of :root, by token name');
  ck(/PLACE_BADGES|BADGE\("gold"\)/.test(src) || /gold.*silver.*bronze/s.test(src),
     'and uses the game’s own place badges');
  ck(!/#[0-9a-fA-F]{6}/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')),
     'with no hex colour written into the tool itself',
     (src.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{6}/) || [''])[0]);

  // The fetch half must not need a browser, and the draw half must not need
  // credentials - that split is what lets the board be read where the keys
  // are and drawn where Chromium is.
  const top = fs.readFileSync(REPO('tools/stakes-top.mjs'), 'utf8');
  ck(!/playwright/i.test(top), 'the fetch half pulls in no browser');
  ck(!/firebase-admin/.test(src), 'and the draw half needs no credentials');
  ck(/orderBy\("bestRunScore"|bestRunScore/.test(top),
     'the fetch runs the board query the game runs', '');
}

fs.rmSync(TMP, { recursive: true, force: true });
for (const [ok, name, detail] of t) console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : '— ' + detail);
const bad = t.filter((x) => !x[0]).length;
console.log(bad ? `\n${bad} of ${t.length} FAILED` : `\nAll ${t.length} passed`);
process.exit(bad ? 1 : 0);
