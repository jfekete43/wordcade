/*
 * Marathon: twenty words a week, the same twenty for everyone, each player
 * walking them in their own order.
 *
 * The four things that carry this mode, all of them silent when broken:
 *
 * THE PER-PLAYER ORDER. Shuffled WITHIN difficulty bands, never across them.
 * A flat shuffle was the obvious version and it is wrong twice over: it
 * throws away the ramp (the hardest word of the week can land at position
 * three) while looking identical from the outside. The shuffle is also what
 * makes the week unspoilable, so it must actually permute — an order that
 * quietly came back sorted would still pass every "is it a permutation" check
 * written carelessly.
 *
 * IDEMPOTENCE OF THE STANDING. Each finished word writes its own run, so the
 * board fields on the user doc are written from totals the run carries rather
 * than incremented. An increment would climb on a retried trigger and look
 * like play nobody did.
 *
 * THE ANSWERS. Twenty words in one document is the biggest secret in the
 * game; one read would hand over a week.
 *
 * THE SCALE. A marathon run is ONE word's payout, so it must stay off the
 * shared "best run today" board like the Daily and Sprint before it.
 *
 * Pure; no emulator and no browser. The functions are lifted out of
 * functions/index.js by source and evaluated, so this runs shipped code.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const REPO = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f);

const fn = fs.readFileSync(REPO('functions/index.js'), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(REPO('index.html'), 'utf8').replace(/\r\n/g, '\n');
const rules = fs.readFileSync(REPO('firestore.rules'), 'utf8');

const t = [];
const ck = (ok, name, detail = '') => t.push([!!ok, name, detail]);
const eq = (name, got, want) => ck(JSON.stringify(got) === JSON.stringify(want), name,
  `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
const grab = (re, what) => {
  const m = fn.match(re);
  if (!m) throw new Error('could not extract ' + what + ' — the anchor moved');
  return m[0];
};

const WORD_DIFFICULTY = JSON.parse(fs.readFileSync(REPO('functions/word-difficulty.json'), 'utf8'));
const DAILY_TARGET_WORDS = JSON.parse(fs.readFileSync(REPO('functions/words.json'), 'utf8')).targetWords;

const src = [
  grab(/const WORD_STATS_PRIOR = \d+;/, 'WORD_STATS_PRIOR'),
  grab(/const MARATHON_WORD_COUNT = \d+;/, 'MARATHON_WORD_COUNT'),
  grab(/const MARATHON_TIER_SPLIT = \[[^\]]*\];/, 'MARATHON_TIER_SPLIT'),
  grab(/function effectiveDifficulty\(word, stats\) \{\n[\s\S]*?\n\}/, 'effectiveDifficulty'),
  grab(/function pickMarathonWords\(stats\) \{\n[\s\S]*?\n\}/, 'pickMarathonWords'),
  grab(/function mulberry32\(seed\) \{\n[\s\S]*?\n\}/, 'mulberry32'),
  grab(/function seedFrom\(str\) \{\n[\s\S]*?\n\}/, 'seedFrom'),
  grab(/function marathonOrderFor\(uid, week, wordCount\) \{\n[\s\S]*?\n\}/, 'marathonOrderFor'),
].join('\n\n');
console.log('extracted from functions/index.js:', src.length, 'chars');

// eslint-disable-next-line no-new-func
const M = new Function('WORD_DIFFICULTY', 'DAILY_TARGET_WORDS',
  `${src}; return { pickMarathonWords, marathonOrderFor, MARATHON_WORD_COUNT, MARATHON_TIER_SPLIT };`)(
  WORD_DIFFICULTY, DAILY_TARGET_WORDS);

const N = M.MARATHON_WORD_COUNT;
const SPLIT = M.MARATHON_TIER_SPLIT;

// ---- the week's words -----------------------------------------------------
eq('the split sums to the word count', SPLIT.reduce((a, b) => a + b, 0), N);
eq('and there are three bands, matching the difficulty thirds', SPLIT.length, 3);
{
  const words = M.pickMarathonWords(null);
  eq('a week draws exactly that many words', words.length, N);
  eq('with no duplicates', new Set(words).size, N);
  ck(words.every((w) => /^[A-Z]{5}$/.test(w)), 'all five uppercase letters', words.slice(0, 3).join(','));
  const all = new Set(DAILY_TARGET_WORDS.map((w) => w.toUpperCase()));
  ck(words.every((w) => all.has(w)), 'all from the real answer list');
  // Stored easy-to-hard: the canonical order IS the ramp, and the per-player
  // shuffle is defined as a permutation within bands of it.
  const d = words.map((w) => (typeof WORD_DIFFICULTY[w] === 'number' ? WORD_DIFFICULTY[w] : 0.5));
  ck(d.every((v, i) => i === 0 || v >= d[i - 1]),
     'and stored in difficulty order, which is what the bands are cut from',
     d.map((x) => x.toFixed(2)).join(' '));
}

// ---- the per-player order ---------------------------------------------------
const bandOf = (i) => (i < SPLIT[0] ? 0 : i < SPLIT[0] + SPLIT[1] ? 1 : 2);

{
  const order = M.marathonOrderFor('player-one', '2026-11', N);
  eq('an order covers every position exactly once', [...order].sort((a, b) => a - b), [...Array(N).keys()]);
  eq('and is as long as the week', order.length, N);

  // The load-bearing property. Position i must hold a word from band i's own
  // slice, or the ramp is gone.
  const crossings = order.map((w, i) => (bandOf(w) === bandOf(i) ? null : `${i}->${w}`)).filter(Boolean);
  eq('no word ever crosses a difficulty band, so the week still ramps', crossings, []);
}

{
  // ...and it must actually shuffle. An implementation that returned the
  // identity would satisfy every check above.
  const order = M.marathonOrderFor('player-one', '2026-11', N);
  const moved = order.filter((w, i) => w !== i).length;
  ck(moved > N / 2, 'and the order is genuinely shuffled, not the canonical one', `${moved} of ${N} moved`);
}

{
  // Different players, same week: different orders. This is the anti-spoiler
  // property — if two players shared an order, "word 12" would be spoilable.
  const a = M.marathonOrderFor('player-one', '2026-11', N);
  const b = M.marathonOrderFor('player-two', '2026-11', N);
  ck(JSON.stringify(a) !== JSON.stringify(b), 'two players get different orders');
  const samePos = a.filter((w, i) => w === b[i]).length;
  ck(samePos < N / 2, 'and they overlap at only a few positions', `${samePos} of ${N} shared`);
}

{
  // Same player, different weeks: different orders, or the second week is
  // the first one again.
  const a = M.marathonOrderFor('player-one', '2026-11', N);
  const b = M.marathonOrderFor('player-one', '2026-12', N);
  ck(JSON.stringify(a) !== JSON.stringify(b), 'the same player gets a different order next week');
}

{
  // Deterministic: the order is re-derivable from uid and week alone, which
  // is what lets anyone answer "why did I get these in this order".
  const a = M.marathonOrderFor('player-one', '2026-11', N);
  const b = M.marathonOrderFor('player-one', '2026-11', N);
  eq('the same uid and week always produce the same order', a, b);
}

{
  // A short list must not drop or invent positions.
  const short = M.marathonOrderFor('player-one', '2026-11', 12);
  eq('a shorter word list still yields a complete permutation',
     [...short].sort((a, b) => a - b), [...Array(12).keys()]);
}

// ---- the standing is written, not incremented -------------------------------
const guessSrc = grab(/exports\.guessMarathonWord = onCall\([\s\S]*?\n\}\)\);/, 'guessMarathonWord');
const career = fn.slice(fn.indexOf("Marathon's live standing"), fn.indexOf("Sprint's career record"));
ck(career.length > 200, 'the Marathon standing block is findable', String(career.length));

ck(/marathonScore: newScore, marathonWords: newWordIndex/.test(guessSrc),
   'the run carries the running totals, so the standing can be set rather than added to');
ck(!/marathonScore: FieldValue\.increment|marathonWords: FieldValue\.increment/.test(career),
   'the standing is never incremented — a retried trigger would climb on its own');
ck(/update\.marathonScore = incoming;/.test(career), 'it is set from the run\'s own total');
ck(/incoming > priorInWeek/.test(career),
   'and only ever moves forward, so a late-delivered earlier word cannot drag it back');
ck(/user\.marathonKey === run\.marathonKey[\s\S]{0,120}: -1;/.test(career),
   'a previous week does not count against this one, which is what resets the board');

// One run per WORD, keyed on the position, so a retry lands on the same doc.
ck(/doc\(`marathon_\$\{uid\}_\$\{week\}_\$\{wordIndex\}`\)/.test(guessSrc),
   'each finished word writes its own run, with an id that makes a retry a no-op');
ck(/score: earned,/.test(guessSrc),
   "and that run's score is the one word's payout, not the week's total");

// ---- scale: Marathon stays off the Stakes boards ---------------------------
// A Marathon run document is ONE WORD's payout, so it is the sharpest
// mismatch of the three against an endless Stakes run. This used to be an
// inline mode test in front of dayBestScore and nowhere else; bestRunScore
// and periodBestScore took every mode, so Marathon words were feeding the
// Stakes all-time and weekly boards. Run, not matched.
const stakesRun = new Function(
  `${fn.match(/function isStakesRun\(run\) \{\n[\s\S]*?\n\}/)[0]}\nreturn isStakesRun;`)();
ck(!stakesRun({ mode: 'marathon' }), 'a Marathon word is not a Stakes run');
for (const m of ['daily', 'sprint']) {
  ck(!stakesRun({ mode: m }), `and ${m} is excluded alongside it`);
}
ck(stakesRun({}), 'while a Stakes run, which carries no mode at all, is');
const stakesSites = [
  [/if \(isStakesRun\(run\) && score > Math\.max\(0, Number\(user\.bestRunScore\)/, 'the all-time best'],
  [/if \(isStakesRun\(run\) && score > priorInWindow\)/, "the week's best"],
  [/if \(isStakesRun\(run\)\) \{\n      const dayKey/, "today's best"],
];
for (const [re, what] of stakesSites) {
  ck(re.test(fn), `${what} is guarded by isStakesRun`, String(re));
}

// ---- the week's words are unreachable ---------------------------------------
ck(/match \/marathonPuzzles\/\{week\} \{\s*\n\s*allow read, write: if false;/.test(rules),
   'no client can read the week\'s twenty words');
// `weeks`, not `months`. The old monthly attempts are left where they are and
// are no longer matched by any rule, which is the right answer for a
// half-finished marathon from a period that is over.
ck(!/marathonAttempts\/\{userId\}\/months\//.test(rules),
   'the monthly attempt path is gone rather than left readable alongside it');
ck(/match \/marathonAttempts\/\{userId\}\/weeks\/\{week\} \{\s*\n\s*allow read: if isOwner\(userId\);\s*\n\s*allow write: if false;/.test(rules),
   'a player reads their own attempt and writes nothing — order and score live there');
for (const f of ['marathonScore', 'marathonWords', 'marathonKey']) {
  ck(new RegExp(`!\\('${f}' in request\\.resource\\.data\\)`).test(rules),
     `a new account cannot arrive with ${f} already set`);
}

// The attempt the client receives must never carry the words.
//
// RUN, not matched. This read the source text for "words" and stripped the
// identifiers that legitimately contain it, which made it a check on the
// COMMENTS as much as the code - a comment explaining why the words are
// absent failed it. What matters is the object that comes back, so the
// attempt is handed a hostile one carrying the answers and the result is
// searched for them.
const pub = grab(/function publicMarathonState\(attempt, currentWord\) \{\n[\s\S]*?\n\}/, 'publicMarathonState');
{
  const publicState = new Function(`${pub}\nreturn publicMarathonState;`)();
  const ANSWERS = ['CRANE', 'SLOTH', 'PRISM'];
  const out = publicState({
    week: '2026-11-02', wordIndex: 1, wordCount: 3, score: 500, wordsSolved: 1,
    status: 'active',
    // Neither of these is on a real attempt; both are what a careless future
    // edit would put there, and the point is that copying the attempt
    // wholesale would hand them over.
    words: ANSWERS,
    order: [2, 0, 1],
    history: [{ guesses: ['CRANE'], solved: true }, { guesses: [], solved: false }, { guesses: [], solved: false }],
  }, null);
  const flat = JSON.stringify(out);
  for (const w of ANSWERS) {
    ck(!flat.includes(w), `the public attempt never carries ${w}`, flat.slice(0, 200));
  }
  ck(!('words' in out), 'nor a words key at all', Object.keys(out).join(','));
  // `order` is the player's own permutation of INDICES, which is safe on its
  // own - but it is also not needed client-side, and anything sent is a
  // thing that has to stay safe.
  ck(!('order' in out), 'nor the order, which the client never needs', Object.keys(out).join(','));
  // What it DOES carry: the player's own guess counts, which is what the
  // end-of-week share is drawn from.
  ck(Array.isArray(out.results) && out.results.length === 3,
     'but it does carry one result per position', JSON.stringify(out.results));
  eq('a solved word reports its guess count', out.results[0], { guesses: 1, solved: true });
  eq('and an unplayed one reports nothing yet', out.results[2], { guesses: 0, solved: false });
}
ck(/revealedWord: currentWord \|\| null/.test(pub),
   'only an already-finished word is ever revealed');

// ---- the board's index exists -------------------------------------------------
{
  const idx = JSON.parse(fs.readFileSync(REPO('firestore.indexes.json'), 'utf8'));
  const want = [['marathonKey', 'ASCENDING'], ['marathonScore', 'DESCENDING']];
  const has = (idx.indexes || []).some((i) => i.collectionGroup === 'users'
    && i.fields.length === want.length
    && i.fields.every((f, n) => f.fieldPath === want[n][0] && f.order === want[n][1]));
  ck(has, 'the standings have the composite index they query, or the board is empty in production and green here');
}

// ---- the week boundary ---------------------------------------------------------
ck(/onSchedule\(\{ schedule: "5 0 \* \* 1", timeZone: "America\/New_York" \}/.test(fn),
   'a new week of words is generated on Monday, Eastern');
// The schedule and the key have to agree about when a week starts, or the
// generator writes next week's puzzle into this week's document for a few
// minutes - or misses it entirely. periodKeyFor's Monday is the definition.
ck(/function getMarathonKeyStr\(\) \{\n  return periodKeyFor\(new Date\(\), "weekly"\);/.test(fn),
   'and the key it writes under is periodKeyFor\'s Monday, not a second idea of a week');
const gen = grab(/exports\.generateMarathonPuzzle = onSchedule\([\s\S]*?\n\}\);/, 'generateMarathonPuzzle');
ck(/if \(snap\.exists\) return;/.test(gen),
   'and a week already in progress is never overwritten, which would void everyone\'s score');

// ---- the two sides agree on when a week starts -----------------------------
// Both delegate to their own periodKeyFor, and both ask for "weekly" by name
// rather than taking the default - LEADERBOARD_PERIOD can be flipped to
// monthly, and that is a decision about the leaderboard's window, not about
// how long a marathon lasts. Run, not matched: a marathon keyed one day apart
// on the two sides is a client that can never find its own attempt.
{
  const lift = (src, decls) => new Function(`${decls}\n${src}\nreturn periodKeyFor;`)();
  const serverKey = lift(
    (fn.match(/function periodKeyFor\(when, period\) \{\n[\s\S]*?\n\}/) || [''])[0],
    (fn.match(/function etParts\(when\) \{\n[\s\S]*?\n\}/) || [''])[0]
    + '\n' + (fn.match(/const LEADERBOARD_PERIOD = "[^"]*";/) || [''])[0]);
  const clientKey = lift(
    (html.match(/ {8}function periodKeyFor\(when, period\) \{\n[\s\S]*?\n {8}\}/) || [''])[0],
    (html.match(/ {8}function etParts\(when\) \{\n[\s\S]*?\n {8}\}/) || [''])[0]
    + '\n' + (html.match(/ {8}const LEADERBOARD_PERIOD = "[^"]*";/) || [''])[0]);

  // Every day of a week plus both boundaries, so a disagreement cannot hide
  // in the one day nobody tested.
  // From a Monday (2026-11-02), fifteen days: two whole weeks and the first
  // day of a third, so the count below is exact rather than "about two".
  const days = [];
  for (let i = 0; i < 15; i++) days.push(new Date(Date.UTC(2026, 10, 2 + i, 17, 0, 0)));
  const srv = days.map((d) => serverKey(d, 'weekly'));
  const cli = days.map((d) => clientKey(d, 'weekly'));
  eq('server and client key every one of those days the same', srv, cli);
  ck(srv.every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)), 'and the key is a date', srv[0]);
  // Mondays, and only Mondays.
  const mondays = new Set(srv);
  ck([...mondays].every((k) => {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 1;
  }), 'and every key is a Monday', [...mondays].join(','));
  eq('and fifteen days from a Monday touch exactly three weeks', mondays.size, 3);

  ck(/function marathonKeyFor\(d\) \{\n\s+return periodKeyFor\(d, "weekly"\);/.test(html),
     'the client asks for weekly by name');
  ck(/function getMarathonKeyStr\(\) \{\n  return periodKeyFor\(new Date\(\), "weekly"\);/.test(fn),
     'and so does the server');
}

// ---- the client ------------------------------------------------------------------
// Marathon is OPEN again. It spent its closed months with every assertion in
// this file still passing — the puzzle generator, the rules, the screens, the
// handlers and the scoring all still here and still correct — which is what
// made reopening it deleting one word rather than rewriting a mode. The
// Trifecta is behind the same door now.
ck(/marathon: \{ label: "MARATHON", cls: "mode-marathon", color: "var\(--c-marathon\)",\s+blurb: "[^"]+" \}/.test(html),
   'Marathon is in the table and open',
   (html.match(/marathon: \{[^}]*\}/) || [''])[0]);
ck(/gauntlet: \{[^}]*hidden: true/.test(html),
   'and the Trifecta is the one closed now, not deleted',
   (html.match(/gauntlet: \{[^}]*\}/) || [''])[0]);
{
  const nav = (html.match(/<nav class="arcade-menu"[\s\S]*?<\/nav>/) || [''])[0];
  const buttons = (nav.match(/<button/g) || []).length;
  const modes = (html.match(/const MODES = \{[\s\S]*?\n        \};/) || [''])[0];
  const count = (modes.match(/^\s{12}\w+:/gm) || []).length;
  // renderModeNav fills a slot per visible mode and hides the rest, so the
  // markup has to keep a slot for every mode in the table or reopening one
  // would need a markup edit as well.
  eq('and the nav still ships a slot it can come back into', buttons, count);
}
ck(/if \(isMarathonMode\) \{ submitMarathonGuess\(\); \}/.test(html),
   'typing in Marathon reaches the Marathon handler, not checkGuess');
ck(/else if \(target === "marathon"\) await window\.openMarathon\(\);/.test(html),
   'and the only way in is through goToMode, like every other mode');
// The board reads the denormalised fields, which is what makes it live.
const board = html.slice(html.indexOf('async function loadMarathonBoard()'), html.indexOf('function marathonKeyFor'));
ck(/where\("marathonKey", "==", week\)/.test(board) && /orderBy\("marathonScore", "desc"\)/.test(board),
   'the standings read the denormalised week fields off /users');
ck(/collection\(db, "users"\)/.test(board),
   'from /users rather than aggregating /runs, which is what lets it show players mid-week');
ck(/marathonWords/.test(board), 'and show how far through each player is');
// Leaving must not discard a Stakes run, the same way Sprint's leave does not
// — which is now literally the same way: both go through the one restore, so
// this follows it there rather than pinning the line to leaveMarathon's body.
{
  const leave = (html.match(/window\.leaveMarathon = function\(\) \{[\s\S]*?\n        \}/) || [''])[0];
  ck(/showStandardSurface\(\);/.test(leave), 'leaving Marathon goes back through the shared restore', leave.slice(-200));
  const restore = (html.match(/        function showStandardSurface\(\) \{\n[\s\S]*?\n        \}/) || [''])[0];
  ck(/if \(!targetWord\) window\.startNewRun\(\);/.test(restore),
     'leaving Marathon does not discard a Stakes run already in progress', restore);
  // The Marathon progress text is Marathon's own and is not in the shared
  // body, so the leave still has to put the play surface back itself.
  ck(/setMarathonPlaySurfaceVisible\(true\);/.test(leave),
     'and still hands back the board and keyboard on its way out', leave.slice(-240));
}

// ---- the nav still adds up ---------------------------------------------------------
{
  const modes = (html.match(/const MODES = \{[\s\S]*?\n        \};/) || [''])[0];
  const count = (modes.match(/^\s{12}\w+:/gm) || []).length;
  const hidden = (modes.match(/hidden: true/g) || []).length;
  const declared = Number((html.match(/style="--mode-cols: (\d+);/) || [])[1]);
  eq('the markup declares a column per mode a player can reach', declared, count - hidden);
  const buttons = ((html.match(/<nav class="arcade-menu"[\s\S]*?<\/nav>/) || [''])[0].match(/<button/g) || []).length;
  eq('and a button for every mode in the table, open or closed', buttons, count);
  eq('which is six written, four open', [count, count - hidden], [6, 4]);
}


const boardSrc = html.slice(html.indexOf('async function loadMarathonBoard()'),
  html.indexOf('async function loadMarathonBoard()') + 2500);

// ---- the board is not painted into a hidden container -----------------------
// openMarathon calls showStandardPanels(false) to clear the Stakes furniture,
// and that hides #daily-board-container outright — the very element this
// board's rows are written into. Without taking the container back, every row
// landed in a hidden element and the board simply never appeared while
// playing. It looked fine on the landing screen, which does not call
// showStandardPanels at all, which is exactly why it survived review.
{
  const open = html.slice(html.indexOf('window.openMarathon = async function'), html.indexOf('function startMarathonRound'));
  ck(/showStandardPanels\(false\)/.test(open), 'openMarathon clears the Stakes panels', open.slice(0, 80));
  ck(/document\.getElementById\("daily-board-container"\)\.style\.display = "block";/.test(boardSrc),
     'and the board takes the container back before writing into it');
  // The tab row switches between the three STAKES boards. Leaving it up over
  // a Marathon board shows "All Time" highlighted above today's standings.
  ck(/document\.getElementById\("home-board-tabs"\)\.style\.display = "none";/.test(boardSrc),
     'and hides the Stakes tab row, which does not apply to this board');
}
// ...and the tab row comes back on every route out, not just this mode's.
{
  const panels = html.slice(html.indexOf('function showStandardPanels(visible)'));
  ck(/if \(visible\) document\.getElementById\("home-board-tabs"\)\.style\.display = "";/.test(panels.slice(0, 900)),
     'showStandardPanels restores the tab row, so any way back to Stakes restores it');
}


// ---- days left in the week ---------------------------------------------------
// A week-long mode with no visible deadline is just a list; the clock on it is
// the only thing that makes it a marathon. The arithmetic used to be the part
// that failed quietly - a hardcoded month length is right eleven times a year
// - and a week is the same shape of problem with one fewer way to be wrong:
// seven is seven, but the OFF-BY-ONE is still there to get wrong, and it is
// only visibly wrong on the day it matters.
//
// 2026-11-02 is a Monday, which is what a week key is.
{
  const daysSrc = (html.match(/function marathonDaysLeft\(weekKey, todayStr\) \{\n[\s\S]*?\n        \}/) || [''])[0];
  ck(!!daysSrc, 'marathonDaysLeft is findable', daysSrc.slice(0, 60));
  // eslint-disable-next-line no-new-func
  const daysLeft = new Function(`${daysSrc}; return marathonDaysLeft;`)();
  const MON = '2026-11-02';

  // Counting today: Monday has the whole week in front of it.
  eq('Monday has the whole week', daysLeft(MON, MON), 7);
  eq('Tuesday has one fewer', daysLeft(MON, '2026-11-03'), 6);
  eq('Saturday has two', daysLeft(MON, '2026-11-07'), 2);
  eq('and Sunday, the last day, has one', daysLeft(MON, '2026-11-08'), 1);

  // A page left open across the boundary must not report a negative count or
  // a number from the wrong week.
  eq('the next Monday has nothing left', daysLeft(MON, '2026-11-09'), 0);
  eq('and a page open for a fortnight still has nothing left, not a negative',
     daysLeft(MON, '2026-11-20'), 0);
  // Not a thing that happens - the key is derived from today - but it must
  // not read as a week already over.
  eq('a date before the week started reads as the full week', daysLeft(MON, '2026-11-01'), 7);

  // The key is a DATE now, not a month, so the shape it rejects changed with
  // it: "2026-11" used to be the valid form and is now the malformed one.
  eq('a month-shaped key is refused rather than half-parsed', daysLeft('2026-11', '2026-11-02'), null);
  eq('a malformed key yields nothing rather than a number', daysLeft('nonsense', '2026-11-02'), null);
  eq('and so does a malformed date', daysLeft(MON, ''), null);
  eq('and a missing one', daysLeft(MON, null), null);

  // Every day of a real week, in order, with no gaps or repeats: the whole
  // off-by-one surface in one assertion.
  const across = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05',
                  '2026-11-06', '2026-11-07', '2026-11-08'].map((d) => daysLeft(MON, d));
  eq('a week counts down 7 to 1 and never repeats a number', across, [7, 6, 5, 4, 3, 2, 1]);
}

// The header's three numbers sit in the same pills the Stakes score board
// uses, so a box carries its own edge and the wide gap that stood in for one
// is gone. The days field stays LAST, because it is the longest and the one
// that should wrap first on a narrow screen.
{
  const hdr = html.slice(html.indexOf('<div id="marathon-header"'),
                         html.indexOf('\n    </div>', html.indexOf('<div id="marathon-header"')));
  const pills = (hdr.match(/class="stat-pill"/g) || []).length;
  eq('each number sits in its own box', pills, 4); // three shown, plus the COMPLETE swap
  ck(hdr.indexOf('marathon-days') > hdr.indexOf('marathon-score'),
     'and the longest field is still last, so it is the one that wraps', '');
  ck(!/#marathon-header \{ gap:/.test(html),
     'the wider gap went with them, a box having its own edge', '');
  // A pill is a flex column. Showing one with display:block stacks its label
  // and value the wrong way, which is the trap in swapping these two.
  ck(/marathon-progress-text"\)\.style\.display = visible \? "flex"/.test(html),
     'the COMPLETE swap shows a pill as flex, not block', '');
  ck(/marathon-complete-text"\)\.style\.display = visible \? "none" : "flex"/.test(html),
     '...both ways round', '');
}

// The wording, and the one case where a count is the wrong thing to show.
{
  const render = (html.match(/function renderMarathonDaysLeft\(\) \{\n[\s\S]*?\n        \}/) || [''])[0];
  {
    const el = { innerText: '', style: {} };
    // eslint-disable-next-line no-new-func
    const run = (left) => new Function('document', 'marathonAttempt', 'marathonDaysLeft',
      'getTodayDateStr', `${render}\nrenderMarathonDaysLeft();`)(
      { getElementById: () => el }, { week: 'w' }, () => left, () => 'd') || el.innerText;
    eq('the final day says so rather than counting to one', run(1), 'LAST DAY');
    eq('a week that rolled over says so rather than showing a zero', run(0), 'WEEK OVER');
    eq('and every other day carries the count', run(5), '5 DAYS');
    // The label is the pill's; repeating it in the value said it twice.
    ck(!/DAYS LEFT/.test(run(5)), '...without repeating the label the pill already carries', run(5));
    eq('the last few days are marked, so the deadline is felt before it arrives',
       (run(3), el.style.color), 'var(--c-loss)');
    eq('and an ordinary day is not', (run(5), el.style.color), '');
  }
  ck(/var\(--c-loss\)/.test(render), 'the last few days are marked, so the deadline is felt before it arrives');
  ck(/getTodayDateStr\(\)/.test(render), 'today comes from the Eastern date helper, like every other boundary');
  ck(/marathonAttempt && marathonAttempt\.week/.test(render),
     "and the week comes from the server-issued attempt rather than the browser's idea of it");
}


// ---- the board row reads detail, then score ----------------------------------
// Same shape as the Sprint row, and that is the point: the two boards share
// one slot on the home screen, so ending on different things would read worse
// than either choice alone. Both end on the number that decides the order.
{
  // Anchored on the DEFINITION of leaveMarathon - the bare name is also an
  // onclick in the end-modal markup thousands of lines earlier, which has
  // sliced checks in this repo backwards into an empty string repeatedly.
  const from = html.indexOf('async function loadMarathonBoard()');
  const to = html.indexOf('window.leaveMarathon = function');
  ck(from !== -1 && to > from, 'the Marathon board builder is findable', `${from}..${to}`);
  const board = html.slice(from, to);

  const paceAt = board.indexOf('w &middot; ${avg}/w');
  const scoreAt = board.indexOf('boardScore(r.score)');
  ck(paceAt !== -1 && scoreAt !== -1, 'the row carries both a pace and a score', `${paceAt}/${scoreAt}`);
  ck(paceAt < scoreAt, 'and the pace comes first, with the score last', `pace@${paceAt} score@${scoreAt}`);

  const paceSpan = board.slice(board.lastIndexOf('<span', paceAt), paceAt);
  ck(/margin-right: var\(--s-\d+\)/.test(paceSpan),
     'separated by a margin rather than a space, as on the Sprint row', paceSpan);

  // Words completed is what stops the score meaning two things at once: 380
  // over ten words and 380 over twenty are a different player.
  ck(/\$\{words\}w/.test(board), 'and the row says how far through the month the player is');
}

// Both boards in the shared slot agree about where the score goes. A test per
// board would pass while they disagreed with each other.
{
  const builder = (name) => {
    const from = html.indexOf(`async function load${name}Board()`);
    const to = html.indexOf(`window.leave${name} = function`);
    return html.slice(from, to);
  };
  const endsOnScore = (src) => {
    const score = src.indexOf('boardScore(r.score)');
    const muted = src.indexOf('color:var(--c-ink-4); margin-right');
    return muted !== -1 && score !== -1 && muted < score;
  };
  ck(endsOnScore(builder('Sprint')), 'the Sprint row ends on its score');
  ck(endsOnScore(builder('Marathon')), 'and so does the Marathon row, in the same slot');
}

// ---- my own row does not wait for the trigger ------------------------------
// The board reads /users, and onRunCreated writes those fields from a
// Firestore trigger that fires after the guess returns. The reload runs
// 600ms later, which the trigger regularly beats - so a player finished a
// word and watched a board still showing the one before it, intermittently,
// which is the worst way for a bug to present.
{
  const i = html.indexOf('function withMyMarathonRow(rows, week) {');
  ck(i > 0, 'the board merges my own row before rendering', String(i));
  let d = 0, src = '';
  for (let k = html.indexOf('{', i); k < html.length; k++) {
    if (html[k] === '{') d++;
    else if (html[k] === '}') { d--; if (!d) { src = html.slice(i, k + 1); break; } }
  }
  const run = (rows, week, { user = { uid: 'me' }, attempt, profile } = {}) =>
    // eslint-disable-next-line no-new-func
    new Function('currentUser', 'marathonAttempt', 'userProfileData',
      `${src}\nreturn withMyMarathonRow;`)(user, attempt, profile)(rows, week);

  const WEEK = '2026-11-16';
  const mine = (words, score) => ({ week: WEEK, wordIndex: words, score });
  const row = (uid, name, words, score) => ({ uid, name, words, score, equipped: { title: 't' } });

  // The reported case: on word 9 of 20, score 420, board still saying 7w.
  // marathonWords on /users and wordIndex off the callable are the same
  // value - newWordIndex - so there is nothing to estimate.
  {
    const out = run([row('me', 'SLIZZY', 7, 420)], WEEK, { attempt: mine(8, 420) });
    eq('my row catches up to the word I am actually on', [out[0].words, out[0].score], [8, 420]);
    eq('and keeps the name the board drew it with', out[0].name, 'SLIZZY');
    eq('and its cosmetics', out[0].equipped, { title: 't' });
    eq('without duplicating me', out.length, 1);
  }
  // A word that scored moves me up, so the number and the position agree.
  {
    const out = run([row('x', 'RIVAL', 9, 500), row('me', 'SLIZZY', 7, 420)],
                    WEEK, { attempt: mine(8, 560) });
    eq('a scoring word re-sorts me past a rival', out.map((r) => r.name), ['SLIZZY', 'RIVAL']);
    eq('with the real numbers', [out[0].words, out[0].score], [8, 560]);
  }
  // Forwards only. A reload that lands after the trigger has already gone
  // further must not be pulled back by an attempt still in memory.
  eq('a stale local attempt cannot drag the row backwards',
     run([row('me', 'SLIZZY', 12, 900)], WEEK, { attempt: mine(8, 420) })
       .map((r) => [r.words, r.score])[0], [12, 900]);
  eq('and an equal one leaves it alone',
     run([row('me', 'SLIZZY', 8, 420)], WEEK, { attempt: mine(8, 420) })
       .map((r) => [r.words, r.score])[0], [8, 420]);

  // First word of the week: nothing stored yet, so the profile supplies the
  // name rather than the player being absent from their own board.
  {
    const out = run([row('x', 'RIVAL', 3, 200)], WEEK,
                    { attempt: mine(1, 100), profile: { username: 'SLIZZY', equipped: { banner: 'b' } } });
    eq('my first word puts me on the board rather than waiting',
       out.map((r) => r.name), ['RIVAL', 'SLIZZY']);
  }

  // The guards, each of which would otherwise write a number onto the wrong
  // board or the wrong player.
  eq('a board for another week is left alone',
     run([row('me', 'SLIZZY', 7, 420)], '2026-11-09', { attempt: mine(8, 420) })[0].words, 7);
  eq('signed out changes nothing',
     run([row('me', 'SLIZZY', 7, 420)], WEEK, { user: null, attempt: mine(8, 420) })[0].words, 7);
  eq('no attempt in memory changes nothing',
     run([row('me', 'SLIZZY', 7, 420)], WEEK, { attempt: null })[0].words, 7);
  eq('and a zero attempt does not invent a row', run([], WEEK, { attempt: mine(0, 0) }).length, 0);

  // The loader has to actually call it, or the merge is a function nobody runs.
  // Brace-counted to the end of the function rather than a fixed 2500
  // characters: that window sat 242 characters short of the call it checks the
  // moment anything was added above it, and a check that stops finding what it
  // checks reads as a regression in the code rather than in the ruler.
  const loader = (() => {
    const start = html.indexOf('async function loadMarathonBoard()');
    let depth = 0;
    for (let i = html.indexOf('{', start); i < html.length; i++) {
      if (html[i] === '{') depth++;
      else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
    }
    return html.slice(start);
  })();
  ck(/withMyMarathonRow\(rows, week\)/.test(loader),
     'and the loader merges before it renders', loader.slice(0, 200));
  ck(/uid: d\.id/.test(loader),
     'carrying the uid, which is how a row is recognised as mine',
     (loader.match(/[^\n]*rows\.push[^\n]*/) || [''])[0].trim());
}

// ---- the header's numbers survive a finished week --------------------------
// They used to be written only by startMarathonRound(), and a FINISHED week
// never takes that path - openMarathon sends it to the end modal instead. So
// reopening Marathon after clearing the week showed the 0 the markup ships
// with, directly above a board announcing the real total.
{
  const i = html.indexOf('function renderMarathonHeaderValues() {');
  ck(i > 0, 'the header has one writer for its numbers', String(i));
  let d = 0, src = '';
  for (let k = html.indexOf('{', i); k < html.length; k++) {
    if (html[k] === '{') d++;
    else if (html[k] === '}') { d--; if (!d) { src = html.slice(i, k + 1); break; } }
  }
  const run = (attempt) => {
    const els = {};
    // eslint-disable-next-line no-new-func
    new Function('document', 'marathonAttempt', `${src}\nrenderMarathonHeaderValues();`)(
      { getElementById: (id) => (els[id] = els[id] || { innerText: 'UNSET' }) }, attempt);
    return Object.fromEntries(Object.entries(els).map(([k, v]) => [k, k === "marathon-progress-meter" ? {value: v.value, max: v.max} : v.innerText]));
  };

  eq('a cleared week reports what it scored, not a zero',
     run({ wordIndex: 19, wordCount: 20, score: 1310 })['marathon-score'], '1,310');
  eq('...and its word count reads as finished', run({ wordIndex: 19, wordCount: 20, score: 1310 })['marathon-word-index'], 20);
  eq('mid-week is unchanged', run({ wordIndex: 8, wordCount: 20, score: 420 })['marathon-score'], '420');
  eq('and a fresh week really is zero', run({ wordIndex: 0, wordCount: 20, score: 0 })['marathon-score'], '0');
  eq('a thousand is grouped, like every other score on screen',
     run({ wordIndex: 19, wordCount: 20, score: 1310 })['marathon-score'], '1,310');
  {
    let threw = null, wrote = null;
    try { wrote = Object.keys(run(null)).length; } catch (e) { threw = e.message; }
    ck(threw === null, 'no attempt in memory does not throw', String(threw));
    eq('...and writes nothing', wrote, 0);
  }

  eq('the progress meter counts finished words, not the current word',
     JSON.stringify(run({ wordIndex: 8, wordCount: 20, score: 420 })['marathon-progress-meter']), JSON.stringify({value: 8, max: 20}));
  eq('the progress meter is full after the final word',
     JSON.stringify(run({ wordIndex: 19, wordCount: 20, status: 'finished', score: 1310 })['marathon-progress-meter']), JSON.stringify({value: 20, max: 20}));

  // The branch that does not start a round still has a header to fill.
  const opened = html.slice(html.indexOf('if (marathonAttempt.status === "finished") {'),
                            html.indexOf('showMarathonEndModal(marathonAttempt);'));
  ck(/renderMarathonHeaderValues\(\)/.test(opened),
     'and the finished branch fills it before showing the end modal', opened.slice(0, 200));

  // Deliberately NOT called after a guess: wordIndex has already moved on by
  // then, and the finished word is still on screen for its 600ms, so calling
  // it there would count the player onto a word they cannot see yet.
  const afterGuess = html.slice(html.indexOf('marathonAttempt.wordIndex = result.wordIndex;'),
                                html.indexOf('if (result.marathonFinished)'));
  ck(!/renderMarathonHeaderValues\(\)/.test(afterGuess),
     'but not after a guess, which would advance the word counter early', afterGuess.slice(0, 160));
  ck(/marathon-score"\)\.innerText = \(result\.score/.test(html),
     '...where the score alone is written, being the only value that moved', '');
}

for (const [ok, name, detail] of t) console.log(ok ? 'PASS ' : 'FAIL ', name, ok ? '' : ' -> ' + detail);
const bad = t.filter(([ok]) => !ok).length;
console.log(bad ? `\n${bad} of ${t.length} FAILED` : `\nAll ${t.length} passed`);
process.exit(bad ? 1 : 0);
