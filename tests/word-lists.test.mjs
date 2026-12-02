/*
 * The dictionary, and the three copies of it that have to agree.
 *
 * words.js is the source: `rawAnswers` are the words that can BE the puzzle,
 * `rawGuesses` are the rest of what a player is allowed to type. The Cloud
 * Functions cannot parse a browser script at runtime, so they read
 * functions/words.json; the difficulty table is derived from the answers
 * alone. Both are generated, and until this change neither had a generator
 * that anyone had written down - index.js pointed at DEPLOY.md and DEPLOY.md
 * said nothing - so what kept three files of ~13,000 words in step was
 * whoever edited them remembering to do it three times.
 *
 * The audited removal is what turned that into a live problem, so the
 * agreement is pinned here.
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

/*
 * Two lists of ~12,000 words, compared without printing them.
 *
 * The first version of this used eq() for the words.json comparison, so a
 * one-word drift reported itself by dumping both lists - 20,000 characters
 * of output to say that ABACK had become ABACKX. Says where and how many
 * instead.
 */
const sameList = (name, got, want) => {
  if (got.length !== want.length) {
    ck(false, name, `${got.length} entries vs ${want.length}`);
    return;
  }
  const at = got.findIndex((w, i) => w !== want[i]);
  ck(at < 0, name, at < 0 ? '' :
     `${got.length} entries, first difference at ${at}: ${got[at]} vs ${want[at]}`);
};

global.window = {};
// eslint-disable-next-line no-eval
eval(fs.readFileSync(REPO('words.js'), 'utf8'));
const { targetWords: ANSWERS, validGuesses: GUESSES, allValidWords: ALL } = global.window;
const A = new Set(ANSWERS), G = new Set(GUESSES), V = new Set(ALL);

/*
 * Words that may be typed but will never be the answer.
 *
 * Audited by hand against the whole 2,314-word answer list and chosen by the
 * site's owner, one at a time - not matched by a pattern, which is why they
 * are written out. A word on this list is still a perfectly good guess: the
 * ask was that nobody opens the game to find one of these is today's word,
 * not that the game stop knowing them.
 */
const MOVED = [
  'BAWDY', 'BOOBY', 'BOOTY', 'BOSOM', 'BULGE', 'BUXOM', 'CUMIN', 'ERECT', 'FEMME',
  'GONAD', 'GROIN', 'GROPE', 'HAREM', 'HORNY', 'HUSSY', 'HYMEN', 'KINKY', 'LUSTY',
  'PRICK', 'PUBIC', 'RANDY', 'SEMEN', 'SPANK', 'SPERM', 'SPUNK', 'TAINT', 'THONG',
  'TRYST', 'WENCH',
];

// ---- 1. the move itself ----------------------------------------------------
{
  eq('the audited list is the size it was agreed at', MOVED.length, 29);
  const stillAnswers = MOVED.filter((w) => A.has(w));
  eq('none of them can be the answer any more', stillAnswers, []);

  // The half that is easy to get wrong. Deleting these from rawAnswers
  // without adding them to rawGuesses would have made them UNTYPEABLE -
  // allValidWords is built as answers + guesses - so a player who typed one
  // would be told it is not a word. That is not what was asked for.
  const lost = MOVED.filter((w) => !V.has(w));
  eq('but every one of them is still a word the game accepts', lost, []);
  const notGuesses = MOVED.filter((w) => !G.has(w));
  eq('specifically, each is now in the guess list', notGuesses, []);
}

// ---- 2. the ones deliberately kept -----------------------------------------
{
  // These four came up in the same audit and were kept on purpose. Pinned so
  // that a later pass over the list is a decision someone makes rather than
  // something that quietly happens; if they are ever to go, this line is the
  // place to say so.
  const KEPT = ['FANNY', 'SCREW', 'SHAFT', 'WILLY'];
  const gone = KEPT.filter((w) => !A.has(w));
  eq('the four kept after the audit are still answers', gone, []);
}

// ---- 3. the three copies agree ---------------------------------------------
{
  const json = JSON.parse(fs.readFileSync(REPO('functions/words.json'), 'utf8'));
  sameList('words.json carries the same answers, in the same order', json.targetWords, ANSWERS);
  sameList('and the same guesses', json.validGuesses, GUESSES);

  // The difficulty table keys the answer list exactly: a leftover entry for a
  // word that is no longer an answer is harmless, a missing one is a word the
  // grader cannot rank. Both are drift, so both fail.
  const diff = JSON.parse(fs.readFileSync(REPO('functions/word-difficulty.json'), 'utf8'));
  const keys = Object.keys(diff).sort();
  sameList('the difficulty table covers exactly the answers', keys, [...ANSWERS].sort());
  const scored = MOVED.filter((w) => w in diff);
  eq('so the moved words carry no leftover score', scored, []);
}

// ---- 4. the generators exist and are pointed at ----------------------------
{
  // The reason this file exists. A generated file with no generator is kept
  // in step by memory, and memory is what put the comment in index.js
  // pointing at a DEPLOY.md section that was never written.
  for (const tool of ['tools/build-words-json.mjs', 'tools/build-word-difficulty.mjs']) {
    ck(fs.existsSync(REPO(tool)), `${tool} exists`);
  }
  const deploy = fs.readFileSync(REPO('DEPLOY.md'), 'utf8');
  ck(/build-words-json\.mjs/.test(deploy),
     'DEPLOY.md says how to regenerate words.json', '');
  ck(/build-word-difficulty\.mjs/.test(deploy),
     '...and the difficulty table', '');
  const idx = fs.readFileSync(REPO('functions/index.js'), 'utf8');
  ck(/build-words-json\.mjs/.test(idx),
     'and index.js names the generator beside the require, not a doc section',
     (idx.match(/[^\n]*words\.json[^\n]*/) || [''])[0].trim());
}

// ---- 5. the lists are still well formed ------------------------------------
{
  eq('no word is in both lists', ANSWERS.filter((w) => G.has(w)), []);
  eq('no duplicate answers', ANSWERS.length, A.size);
  eq('no duplicate guesses', GUESSES.length, G.size);
  ck(ANSWERS.every((w) => /^[A-Z]{5}$/.test(w)), 'every answer is five capitals');
  ck(GUESSES.every((w) => /^[A-Z]{5}$/.test(w)), 'every guess is five capitals');
  ck(ANSWERS.every((w, i) => i === 0 || ANSWERS[i - 1] <= w), 'the answers are still sorted');
  ck(GUESSES.every((w, i) => i === 0 || GUESSES[i - 1] <= w), 'and so are the guesses');
  // A sanity floor rather than an exact count, which would fail on any
  // legitimate addition to the dictionary.
  ck(ANSWERS.length > 2000, 'the answer list is still a full list', String(ANSWERS.length));
  ck(V.size > 12000, 'and the game still accepts the whole dictionary', String(V.size));
}

for (const [ok, name, detail] of t) console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : '— ' + detail);
const bad = t.filter((x) => !x[0]).length;
console.log(bad ? `\n${bad} of ${t.length} FAILED` : `\nAll ${t.length} passed`);
process.exit(bad ? 1 : 0);
