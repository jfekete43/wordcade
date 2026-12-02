/*
 * Builds functions/words.json from words.js.
 *
 * Run with:  node tools/build-words-json.mjs
 *
 * The Cloud Functions need the same dictionary the client has - to validate a
 * guess and to pick the day's word server-side, without the answer ever being
 * sent to the browser. They read it from words.json rather than parsing
 * words.js at runtime, because words.js is a browser script that assigns to
 * `window` and costs a parse of 90KB on every cold start.
 *
 * That copy had no generator. index.js said it was "generated once via a small
 * script (see the repo's DEPLOY.md)" and DEPLOY.md said nothing about it, so
 * the only thing keeping two files of 12,972 words in step was whoever edited
 * them remembering to do it twice. The first edit to the dictionary in months
 * is what turned that into a real problem, so here is the script.
 *
 * tests/word-lists.test.mjs fails if the two ever disagree.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const REPO = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', f);

global.window = {};
// eslint-disable-next-line no-eval
eval(fs.readFileSync(REPO('words.js'), 'utf8'));
const { targetWords, validGuesses } = global.window;

if (!Array.isArray(targetWords) || !Array.isArray(validGuesses)) {
  throw new Error('words.js did not produce the two lists');
}
// Same shape and the same key order as the file it replaces: one line, no
// pretty-printing. It is loaded by require() and read by nothing human.
fs.writeFileSync(REPO('functions/words.json'), JSON.stringify({ targetWords, validGuesses }));
console.log(`wrote ${targetWords.length} answers and ${validGuesses.length} guesses `
          + `(${targetWords.length + validGuesses.length} valid words) to functions/words.json`);
