/*
 * The word library: what every answer word costs the people who meet it.
 *
 * The aggregate kept three numbers per word - plays, the SUM of guesses
 * across them, and misses. A sum cannot be taken apart again: 2+4 and 3+3
 * are both six, so "how many solved this in three" was unanswerable from
 * what was stored. It records a distribution now.
 *
 * The invariant that makes the table trustworthy is p === sum(d) + f: every
 * play either solved the word in some number of guesses or missed it, and
 * nothing is both or neither. Checked here against the real fold, and again
 * by the backfill before it is allowed to write.
 *
 * A miss and a five-guess solve are deliberately NOT the same thing, even
 * though both cost five guesses. Misses stay in f and out of the
 * distribution; g keeps counting them, because the average guesses a board
 * costs you should include the ones that took everything and still fell.
 *
 * Pure; no emulator, no browser.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const REPO = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f);

const t = [];
const ck = (ok, name, detail = '') => t.push([!!ok, name, detail]);
const eq = (name, got, want) => ck(JSON.stringify(got) === JSON.stringify(want), name,
  `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);

const SRC = fs.readFileSync(REPO('functions/index.js'), 'utf8');
const grab = (re) => { const m = SRC.match(re); if (!m) throw new Error('could not lift ' + re); return m[0]; };
const { targetWords } = JSON.parse(fs.readFileSync(REPO('functions/words.json'), 'utf8'));
const TARGETS = new Set(targetWords.map((w) => w.toUpperCase()));

// The real fold, not a description of it.
const foldSrc = grab(/function foldRunWordLog\(run, words\) \{\n[\s\S]*?\n\}/);
// eslint-disable-next-line no-new-func
const fold = new Function('DAILY_TARGET_SET', `${foldSrc}\nreturn foldRunWordLog;`)(TARGETS);
ck(typeof fold === 'function', 'lifted foldRunWordLog', typeof fold);

// Real answer words, so the fold's own list check does not quietly reject
// the fixtures and leave every assertion below passing on an empty map.
const [A, B, C] = ['CLAIM', 'HOUSE', 'ABYSS'];
for (const w of [A, B, C]) ck(TARGETS.has(w), `${w} is a real answer word, so the fixtures count`);

const run = (...log) => ({ wordLog: log });
const play = (w, g, s = true) => ({ w, g, s });
const foldAll = (...runs) => { const words = {}; for (const r of runs) fold(r, words); return words; };
const sumD = (s) => (s.d || []).reduce((a, b) => a + b, 0);

// ---- 1. a solve lands in its own bucket ------------------------------------
{
  const w = foldAll(run(play(A, 1)), run(play(A, 3)), run(play(A, 3)), run(play(A, 5)));
  eq('solves land in the bucket for the guess they took', w[A].d, [1, 0, 2, 0, 1]);
  eq('plays counts them all', w[A].p, 4);
  eq('and no misses', w[A].f, 0);
  eq('the summed guesses still add up', w[A].g, 1 + 3 + 3 + 5);
  eq('so the average is recoverable', w[A].g / w[A].p, 3);
}

// ---- 2. a miss is not a five -----------------------------------------------
{
  const w = foldAll(run(play(A, 5, true)), run(play(A, 5, false)));
  eq('a five-guess solve is in the distribution', w[A].d, [0, 0, 0, 0, 1]);
  eq('and the miss is not', w[A].f, 1);
  eq('both are plays', w[A].p, 2);
  eq('both cost five guesses toward the average', w[A].g, 10);
  // The distinction the sum could not carry.
  ck(sumD(w[A]) !== w[A].p, 'so the distribution is smaller than the play count when a word falls',
     `${sumD(w[A])} of ${w[A].p}`);
}

// ---- 3. the invariant ------------------------------------------------------
{
  const w = foldAll(
    run(play(A, 2), play(B, 4)),
    run(play(A, 5, false), play(C, 1)),
    run(play(B, 3), play(C, 5, false)),
    run(play(A, 1)),
  );
  for (const word of [A, B, C]) {
    eq(`${word}: every play is either a solve in some bucket or a miss`,
       sumD(w[word]) + w[word].f, w[word].p);
  }
  eq('across all of them too',
     Object.values(w).reduce((a, s) => a + sumD(s) + s.f, 0),
     Object.values(w).reduce((a, s) => a + s.p, 0));
}

// ---- 4. the rules that were already there, still there ---------------------
{
  // One sample per word per run: a client writes this log, so a word repeated
  // inside one run is not three people finding it hard.
  const w = foldAll(run(play(A, 1), play(A, 5), play(A, 5)));
  eq('a word repeated within one run counts once', w[A].p, 1);
  eq('and only its first sample is in the distribution', w[A].d, [1, 0, 0, 0, 0]);

  // Re-checked against the real list rather than trusted.
  const junk = foldAll(run({ w: 'ZZZZZ', g: 2, s: true }, { w: 'CLAIM', g: 9, s: true },
                           { w: 'CLAIM', g: 0, s: true }, { w: 12345, g: 2, s: true }));
  eq('a word that is not an answer is rejected', junk.ZZZZZ, undefined);
  eq('and so is an impossible guess count', junk.CLAIM, undefined);

  const empty = foldAll({}, { wordLog: null }, { wordLog: [] });
  eq('a run with no log contributes nothing', Object.keys(empty).length, 0);
}

// ---- 5. a word counted before the distribution existed ---------------------
{
  // The stored map is full of { p, g, f } with no d. The fold must not crash
  // on them and must not pretend their history is in the new bucket.
  const words = { [A]: { p: 40, g: 120, f: 5 } };
  fold(run(play(A, 2)), words);
  eq('a legacy word gains a distribution', words[A].d, [0, 1, 0, 0, 0]);
  eq('its play count keeps counting', words[A].p, 41);
  // And this is exactly why the backfill exists: the invariant is false for
  // that word until every run it came from has been folded again.
  ck(sumD(words[A]) + words[A].f !== words[A].p,
     'but its old plays are unaccounted for until the backfill runs',
     `${sumD(words[A])} + ${words[A].f} != ${words[A].p}`);
}

// ---- 6. the difficulty maths is untouched ----------------------------------
{
  // effectiveDifficulty reads p and g only. Adding d must not move a single
  // word's score, because those scores pick the Sprint and Marathon words.
  const fn = new Function('WORD_DIFFICULTY', 'WORD_STATS_PRIOR', `
    ${grab(/function effectiveDifficulty\(word, stats\) \{\n[\s\S]*?\n\}/)}
    return effectiveDifficulty;
  `)({ CLAIM: 0.4 }, 20);
  const before = fn('CLAIM', { CLAIM: { p: 10, g: 35, f: 1 } });
  const after = fn('CLAIM', { CLAIM: { p: 10, g: 35, f: 1, d: [0, 2, 3, 3, 1] } });
  eq('the distribution does not change a word’s difficulty', after, before);
  ck(before > 0 && before < 1, 'and the score is still on its 0..1 scale', String(before));
}

// ---- 7. the backfill uses the fold rather than its own copy ----------------
{
  const tool = fs.readFileSync(REPO('tools/backfill-word-stats.mjs'), 'utf8');
  ck(/foldRunWordLog\(run, words\) \\\{|foldRunWordLog/.test(tool), 'the backfill names the fold');
  ck(/functions\/index\.js/.test(tool) && /match\(|grab\(/.test(tool),
     '...and lifts it out of functions/index.js rather than reimplementing it');
  // The tell for a second copy: the fold's own body appearing in the tool.
  ck(!/cur\.p \+= 1/.test(tool), 'there is no second copy of the fold in the tool');

  // It must check the invariant before overwriting a working aggregate.
  ck(/REFUSING TO WRITE/.test(tool), 'and refuses to write a map that does not add up');
  ck(/merge: false/.test(tool),
     'and replaces the map rather than merging, so stale words cannot survive');
  ck(/--dry-run/.test(tool), 'with a dry run, because it overwrites a live document');
}

// ---- 8. the page the numbers end up on ------------------------------------
const R = await import('../tools/word-stats-render.mjs');
{
  // wordRow turns the stored shape into a row, and refuses to invent
  // anything for a word nobody has met.
  const empty = R.wordRow('ABACK', undefined);
  eq('an unplayed word has no plays', empty.plays, 0);
  eq('...no average', empty.avg, null);
  eq('...no solve rate', empty.solveRate, null);
  eq('...and an empty distribution rather than a missing one', empty.dist, [0, 0, 0, 0, 0]);

  const r = R.wordRow('CLAIM', { p: 10, g: 34, f: 2, d: [0, 1, 4, 2, 1] });
  eq('a played word counts its solves', r.solved, 8);
  eq('its misses', r.fails, 2);
  eq('its average over every play, misses included', r.avg, 3.4);
  eq('and its solve rate', r.solveRate, 0.8);

  // The invariant, checked by the renderer as well as the backfill, because
  // the page would render a wrong row perfectly happily.
  eq('a row that adds up passes', R.checkRows([r]), []);
  const bad = R.wordRow('CLAIM', { p: 10, g: 34, f: 2, d: [0, 1, 1, 1, 1] });
  ck(R.checkRows([bad]).length === 1, 'a row that does not add up is reported', JSON.stringify(R.checkRows([bad])));
  eq('an unplayed row cannot fail it', R.checkRows([empty]), []);
}

{
  // The furniture is borrowed, never copied. A page carrying its own palette
  // is how every other hand-written page ended up needing a test to stop it
  // drifting; this one has no copy to drift.
  const donor = fs.readFileSync(REPO('strategy.html'), 'utf8');
  const f = R.borrowFurniture(donor);
  ck(f.style.startsWith('<style>') && f.style.length > 2000, 'the stylesheet is lifted from a real page',
     `${f.style.length} chars`);
  ck(f.style.includes('--c-page'), '...palette and all');
  ck(/googlesyndication/.test(f.ads), 'and the ad tag with it');
  ck(/consent\.js/.test(f.tail), 'and the consent script');
  // Called, not passed. The first version handed ck the function itself,
  // which is truthy, so it asserted nothing at all and passed either way.
  let threw = false;
  try { R.borrowFurniture('<html></html>'); } catch { threw = true; }
  ck(threw, 'a donor with no stylesheet throws rather than shipping a naked table');

  const src = fs.readFileSync(REPO('tools/word-stats-render.mjs'), 'utf8');
  ck(!/--c-page:\s*#/.test(src), 'the renderer hardcodes no palette value of its own');
}

{
  // The whole table, rendered.
  const words = ['ABACK', 'CLAIM', 'HOUSE'];
  const stats = { CLAIM: { p: 10, g: 34, f: 2, d: [0, 1, 4, 2, 1] }, HOUSE: { p: 3, g: 6, f: 0, d: [1, 1, 1, 0, 0] } };
  const rows = words.map((w) => R.wordRow(w, stats[w]));
  const html = R.renderWordStatsPage({
    rows, furniture: R.borrowFurniture(fs.readFileSync(REPO('strategy.html'), 'utf8')),
    updated: '9 December 2026', totalWords: words.length,
  });

  eq('every word gets a row', (html.match(/<tr[ >]/g) || []).length - 1, words.length);
  for (const w of words) ck(html.includes(`<code>${w}</code>`), `${w} is in the table`);
  eq('nine columns', (html.match(/<th /g) || []).length, 9);

  // The rows are real markup, not drawn by script from a blob. A crawler
  // reads the first and not the second, and this table IS the page.
  ck(!/JSON\.parse|const DATA =/.test(html), 'the data is not a JSON blob the script has to render');
  ck(html.indexOf('<code>CLAIM</code>') < html.indexOf('<script>'),
     'and the table is in the markup ahead of any script');

  // An unplayed word is marked and sorts as unknown rather than as zero.
  const abackRow = html.slice(html.indexOf('<code>ABACK</code>') - 120, html.indexOf('<code>ABACK</code>') + 400);
  ck(/class="unplayed"/.test(abackRow), 'an unplayed word is marked as such', abackRow.slice(0, 80));
  ck(/data-v="-1"/.test(abackRow), '...and its cells carry the unknown sentinel');
  ck(!/>0</.test(abackRow), '...and show no zeroes, which would read as a real measurement');

  // The sink applies to the numbers and not to the alphabet.
  ck(/data-k"\) !== "w"/.test(html) || /!== "w"/.test(html),
     'unplayed rows sink on numeric columns only, so A-Z stays A-Z');

  // Head furniture a page needs to be indexed at all.
  for (const [what, re] of [
    ['a canonical', /rel="canonical" href="https:\/\/lexathon\.gg\/word-stats\.html"/],
    ['a title', /<title>[^<]{20,}<\/title>/],
    ['a description', /<meta name="description" content="[^"]{60,}"/],
    ['an og:image', /og:image/],
    ['no noindex', /^(?!.*noindex)/s],
  ]) ck(re.test(html), `the page has ${what}`);

  // The counts in the prose are derived, not written twice.
  ck(/3 of 3 answer words/.test(html) === false, 'the summary counts only the words with data',
     (html.match(/\d+<\/strong> of [\d,]+ answer words/) || [''])[0]);
  ck(/<strong>2<\/strong> of 3 answer words/.test(html),
     '...2 of 3 here', (html.match(/<strong>\d+<\/strong> of [\d,]+ answer words/) || [''])[0]);
  ck(/13<\/strong> boards/.test(html), 'and totals the plays across them',
     (html.match(/<strong>[\d,]+<\/strong> boards/) || [''])[0]);
}

{
  // An empty aggregate is the state this ships in, so it must not render a
  // page that says "NaN guesses a word".
  const rows = ['ABACK', 'CLAIM'].map((w) => R.wordRow(w, undefined));
  const html = R.renderWordStatsPage({
    rows, furniture: R.borrowFurniture(fs.readFileSync(REPO('strategy.html'), 'utf8')),
    updated: '9 December 2026', totalWords: 2,
  });
  ck(!/NaN|undefined|Infinity/.test(html), 'an empty aggregate renders without NaN',
     (html.match(/NaN|undefined|Infinity/) || [''])[0]);
  ck(/No words have been played yet/.test(html), '...and says so plainly');
}

{
  // The build tool refuses to publish a table that does not add up, and owns
  // the sitemap entry so the URL cannot be listed before the page exists.
  const tool = fs.readFileSync(REPO('tools/build-word-stats-page.mjs'), 'utf8');
  ck(/REFUSING TO WRITE/.test(tool), 'the build refuses a table that does not add up');
  ck(/checkRows/.test(tool), '...using the shared check rather than its own');
  ck(/sitemap\.xml/.test(tool), 'and it adds the page to the sitemap itself');
  ck(/OUT === path\.join\(REPO, "word-stats\.html"\)/.test(tool),
     '...only when writing the real page, so a preview cannot touch it');
  const wf = fs.readFileSync(REPO('.github/workflows/gauntlet-archive.yml'), 'utf8');
  ck(/build-word-stats-page\.mjs/.test(wf), 'the nightly job rebuilds it');
  ck(/git add word-stats\.html sitemap\.xml/.test(wf), 'and commits both');
}

// ---- 9. not yet migrated is not broken ------------------------------------
/*
 * The nightly job failed its first night with "1,179 words do not add up" on
 * a perfectly healthy aggregate: every word in it had been counted before
 * the distribution existed, so every word had plays and no breakdown, and
 * the guard that refuses to publish a wrong table could not tell a migration
 * from corruption. Then the commit step died on `git add` of a file the
 * build had quite correctly declined to write.
 *
 * Four states, and only one of them is an error.
 */
{
  const legacyWord = R.wordRow('CLAIM', { p: 40, g: 130, f: 5 });
  ck(legacyWord.legacy, 'a word with plays and no distribution is legacy');
  eq('and is not reported as failing to add up', R.checkRows([legacyWord]), []);
  eq('it is reported as needing the backfill', R.legacyRows([legacyWord]), ['CLAIM']);

  // An empty d IS a distribution: nobody has solved it, which is a claim.
  const zeroed = R.wordRow('CLAIM', { p: 5, g: 25, f: 5, d: [0, 0, 0, 0, 0] });
  ck(!zeroed.legacy, 'an empty-but-present distribution is not legacy');
  eq('...and five plays that all fell add up fine', R.checkRows([zeroed]), []);

  const corrupt = R.wordRow('CLAIM', { p: 40, g: 130, f: 5, d: [0, 1, 1, 1, 1] });
  ck(!corrupt.legacy, 'a word that HAS a distribution is never legacy');
  ck(R.checkRows([corrupt]).length === 1, '...so a wrong one is still caught');
  eq('and it is not mistaken for a migration', R.legacyRows([corrupt]), []);

  const fresh = R.wordRow('ABACK', undefined);
  ck(!fresh.legacy, 'a word nobody has played is not legacy either');
}

// ---- 10. and the build does the right thing with each ----------------------
{
  // spawnSync, not execFileSync: the legacy path exits 0 and says why on
  // stderr, and execFileSync returns only stdout when a command succeeds -
  // so the check that it names the fix passed on an empty string.
  const { spawnSync } = await import('child_process');
  const os = await import('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
  const build = (words, env = {}) => {
    const data = path.join(dir, 'd.json');
    fs.writeFileSync(data, JSON.stringify({ words }));
    const out = path.join(dir, 'p.html');
    if (fs.existsSync(out)) fs.unlinkSync(out);
    const r = spawnSync('node', [REPO('tools/build-word-stats-page.mjs'), `--data=${data}`, `--out=${out}`],
      { encoding: 'utf8', env: { ...process.env, ...env } });
    return { code: r.status, err: String(r.stderr || ''), log: String(r.stdout || ''), wrote: fs.existsSync(out) };
  };

  const legacy = build({ CLAIM: { p: 40, g: 130, f: 5 } });
  eq('a pre-backfill aggregate does not fail the job', legacy.code, 0);
  ck(!legacy.wrote, '...and publishes nothing rather than a table of zeroes');
  ck(/backfill-word-stats/.test(legacy.err), '...and names the command that fixes it', legacy.err.slice(0, 90));

  const annotated = build({ CLAIM: { p: 40, g: 130, f: 5 } }, { GITHUB_ACTIONS: 'true' });
  ck(/::warning title=/.test(annotated.log),
     'on a runner it raises a warning, so a quiet skip is still visible', annotated.log.slice(0, 80));

  const corrupt = build({ CLAIM: { p: 40, g: 130, f: 5, d: [0, 1, 1, 1, 1] } });
  ck(corrupt.code !== 0, 'genuinely wrong numbers still fail the build', String(corrupt.code));
  ck(!corrupt.wrote, '...and still publish nothing');
  ck(/REFUSING TO WRITE/.test(corrupt.err), '...and say so', corrupt.err.slice(0, 60));

  const good = build({ CLAIM: { p: 10, g: 34, f: 2, d: [0, 1, 4, 2, 1] } });
  eq('a rebuilt aggregate publishes', good.code, 0);
  ck(good.wrote, '...and writes the page');

  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- 11. the commit step survives there being no page ----------------------
{
  const wf = fs.readFileSync(REPO('.github/workflows/gauntlet-archive.yml'), 'utf8');
  const step = wf.slice(wf.indexOf('Commit the word library page'));
  ck(/if \[ ! -f word-stats\.html \]/.test(step),
     'the commit step checks the page exists before adding it', step.slice(0, 200));
  ck(step.indexOf('! -f word-stats.html') < step.indexOf('git add word-stats.html'),
     '...before the git add that otherwise exits 128, not after');
}

for (const [ok, name, detail] of t) console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : '— ' + detail);
const bad = t.filter((x) => !x[0]).length;
console.log(bad ? `\n${bad} of ${t.length} FAILED` : `\nAll ${t.length} passed`);
process.exit(bad ? 1 : 0);
