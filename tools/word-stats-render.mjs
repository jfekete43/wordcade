/*
 * The word library page: every answer word, and what it cost the people who
 * met it.
 *
 * Pure. Takes the wordStats aggregate and the answer list, returns a string.
 * No Firestore, no clock, no filesystem beyond reading the furniture it
 * borrows - which is the split gauntlet-archive-render.mjs already uses, and
 * for the same reason: everything that DECIDES what the page says can be run
 * against fixtures, and the program that reads Firestore only reads Firestore.
 *
 * THE FURNITURE IS BORROWED, NOT COPIED. The stylesheet, the ad tag and the
 * analytics scripts are lifted out of strategy.html at build time. Every
 * hand-written page carries a verbatim copy of the palette and a test exists
 * because those copies drift; this page cannot drift, because it has no copy
 * of its own. Move the palette and this page moves with it on the next build.
 *
 * The table is rendered as real rows rather than drawn by script from a JSON
 * blob. A crawler reads the markup and not the script, and a page whose
 * entire content arrives via JavaScript is a page with no content - which
 * matters here, because this table is the one thing on the site nobody else
 * has. Sorting and filtering are the only things JavaScript does.
 */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/*
 * One row's numbers, from the stored { p, g, f, d } or from nothing.
 *
 * A word nobody has met yet is not a word that is easy, so every derived
 * figure stays null rather than becoming a zero that would sort to the top
 * of "fewest guesses" and sit there looking like the easiest word in the
 * game.
 */
export function wordRow(word, s) {
  const plays = Number(s && s.p) || 0;
  const fails = Number(s && s.f) || 0;
  const hasDist = Array.isArray(s && s.d);
  const dist = hasDist ? s.d.map((n) => Number(n) || 0) : [0, 0, 0, 0, 0];
  const solved = dist.reduce((a, b) => a + b, 0);
  return {
    word,
    plays,
    dist,
    fails,
    solved,
    /*
     * Played, but counted before the distribution existed: p and f and no d
     * at all. Not corruption - it is every word in the aggregate until the
     * backfill has run once - and telling the two apart matters, because one
     * is a migration waiting to happen and the other is a reason to stop.
     *
     * Learned the hard way: the first version treated them the same, so the
     * nightly job failed with "1,179 words do not add up" on a perfectly
     * healthy aggregate that simply had not been rebuilt yet.
     */
    legacy: plays > 0 && !hasDist,
    // The mean over every play, misses included: a board that took all five
    // and still fell cost five guesses, and hiding that would make the
    // hardest words look easier than the merely awkward ones.
    avg: plays ? Number(s.g) / plays : null,
    // Of the people who met it, how many walked away with it.
    solveRate: plays ? solved / plays : null,
  };
}

/*
 * p === sum(d) + f for every word, which is what makes the table readable as
 * "of N people, this many got it in three and this many never did". A word
 * that fails it is reported rather than drawn: the page would still render,
 * but its rows would quietly not add up and nobody would know which.
 */
export function checkRows(rows) {
  // Only rows that CLAIM a distribution. A legacy row has none to disagree
  // with; it is reported separately, and by a path that does not fail a
  // nightly job over a migration nobody has run yet.
  return rows.filter((r) => r.plays && !r.legacy && r.solved + r.fails !== r.plays)
    .map((r) => `${r.word}: ${r.solved} solved + ${r.fails} missed != ${r.plays} plays`);
}

// Words counted before the distribution existed. Non-empty means the
// aggregate needs tools/backfill-word-stats.mjs run against it once.
export function legacyRows(rows) {
  return rows.filter((r) => r.legacy).map((r) => r.word);
}

/*
 * One cell. The sort key lives on the <td> and nowhere else.
 *
 * The first version wrapped every number in a <span data-v> inside a <td>
 * that already carried the same attribute - 2,285 rows times nine columns is
 * twenty thousand elements, and half of them were a duplicate of their own
 * parent. Measured: it was 1.3MB of markup for a table that says 31KB over
 * the wire either way, but the DOM a phone has to build is real.
 *
 * -1 marks a word nobody has met. It is a sentinel, not an ordering: the
 * comparator groups unplayed rows to the bottom in both directions, because
 * sorting by lowest average is "easiest first" and a word with no evidence
 * is not evidence of ease. A 0 would have been worse still - it would have
 * been a real value, and indistinguishable from a word solved in no guesses.
 */
const cell = (v, digits = 0, cls = 'n') => (v == null
  ? `<td class="${cls}" data-v="-1">&mdash;</td>`
  : `<td class="${cls}" data-v="${v}">${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}</td>`);

function tableRows(rows) {
  return rows.map((r) => `<tr${r.plays ? '' : ' class="unplayed"'}>`
      + `<td class="w" data-v="${r.word}"><code>${esc(r.word)}</code></td>`
      + cell(r.plays || null)
      + r.dist.map((n) => cell(r.plays ? n : null)).join('')
      + cell(r.plays ? r.fails : null)
      + cell(r.avg, 2)
      + '</tr>').join('\n');
}

/*
 * Lifts the stylesheet, ad tag and analytics scripts out of a hand-written
 * page so this one carries no copy of its own. Throws rather than rendering
 * a page with no styling, because a silent fallback here would ship a naked
 * table and look like a broken deploy.
 */
export function borrowFurniture(donorHtml) {
  const style = donorHtml.match(/<style>[\s\S]*?<\/style>/);
  if (!style) throw new Error('could not lift the stylesheet out of the donor page');
  const ads = donorHtml.match(/<script async src="https:\/\/pagead2\.googlesyndication\.com[\s\S]*?<\/script>/);
  const tail = [...donorHtml.matchAll(/<script defer[\s\S]*?<\/script>/g)].map((m) => m[0]);
  return { style: style[0], ads: ads ? ads[0] : '', tail: tail.join('\n    ') };
}

export function renderWordStatsPage({ rows, furniture, updated, totalWords }) {
  const played = rows.filter((r) => r.plays);
  const totalPlays = played.reduce((a, r) => a + r.plays, 0);
  const allSolved = played.reduce((a, r) => a + r.solved, 0);
  const allFails = played.reduce((a, r) => a + r.fails, 0);
  const overallAvg = totalPlays
    ? played.reduce((a, r) => a + r.avg * r.plays, 0) / totalPlays : null;

  const TITLE = 'Every Answer Word, And How Hard It Really Is | Lexathon';
  const DESC = `How often each of the ${totalWords.toLocaleString('en-US')} answer words has been `
    + 'solved in one, two, three, four or five guesses, and how often it was missed entirely. '
    + 'Measured from real play, not estimated.';
  const OG = 'Every answer word, measured';

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(TITLE)}</title>
    <meta name="description" content="${esc(DESC)}">
    <link rel="canonical" href="https://lexathon.gg/word-stats.html">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Lexathon">
    <meta property="og:url" content="https://lexathon.gg/word-stats.html">
    <meta property="og:title" content="${esc(OG)}">
    <meta property="og:description" content="${esc(DESC)}">
    <meta property="og:image" content="https://lexathon.gg/og-card.png?v=09c3b401">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="Lexathon - a competitive five-letter word game. A row of letter tiles spelling RIVAL, two blue, one amber.">
    <meta property="og:locale" content="en_US">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(OG)}">
    <meta name="twitter:description" content="${esc(DESC)}">
    <meta name="twitter:image" content="https://lexathon.gg/og-card.png?v=09c3b401">
    <link rel="icon" href="/favicon.ico" sizes="any">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    ${furniture.style}
    <style>
        /* The table is nine columns wide and the narrowest phone is 280px,
           so it scrolls inside its own box. The PAGE must not scroll
           sideways - tests/mobile-layout.test.mjs checks exactly that on
           every file in the repo root, and a bare wide table fails it. */
        .scroller { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 0 0 var(--s-6); }
        .scroller table { margin: 0; min-width: 560px; }
        th.s { cursor: pointer; user-select: none; white-space: nowrap; }
        th.s:hover { color: var(--c-endless); }
        th.s::after { content: "\\2195"; opacity: .35; margin-left: 4px; font-size: .85em; }
        th.s[aria-sort="ascending"]::after { content: "\\2191"; opacity: 1; }
        th.s[aria-sort="descending"]::after { content: "\\2193"; opacity: 1; }
        td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
        td.w code { font-weight: 700; letter-spacing: .5px; }
        tr.unplayed td { color: var(--c-ink-5); }
        tr.unplayed td[data-v="-1"] { opacity: .45; }
        .controls { display: flex; gap: var(--s-5); flex-wrap: wrap; align-items: center; margin-bottom: var(--s-5); }
        .controls input[type="search"] {
            flex: 1 1 180px; min-width: 0; padding: 8px 10px; font: inherit;
            border: 1px solid var(--c-line-2); border-radius: var(--r-2);
            background: var(--c-panel); color: var(--c-ink);
        }
        .controls label { display: flex; align-items: center; gap: 6px; font-size: var(--fs-3); color: var(--c-ink-3); }
        #count { font-size: var(--fs-2); color: var(--c-ink-5); }
    </style>
    ${furniture.ads}
</head>
<body>

    <div class="container">
        <h1>Every Answer Word, Measured</h1>

        <p class="lede">Every word that can be the answer, and what it actually costs: how many
        people solved it in one guess, in two, in five, and how many never did. These are
        measured from real games, not estimated from the shape of the word.</p>

        <p>${played.length === 0
          ? 'No words have been played yet. The table below lists every answer word; the numbers fill in as people play.'
          : `<strong>${played.length.toLocaleString('en-US')}</strong> of ${totalWords.toLocaleString('en-US')} answer words
             have been played at least once, across <strong>${totalPlays.toLocaleString('en-US')}</strong> boards.
             ${allSolved.toLocaleString('en-US')} were solved and ${allFails.toLocaleString('en-US')} fell,
             at an average of <strong>${overallAvg.toFixed(2)}</strong> guesses a word.`}</p>

        <p>Columns <strong>1</strong> to <strong>5</strong> are how many people solved the word in
        that many guesses. <strong>Missed</strong> is how many ran out. <strong>Avg</strong> counts
        a miss as the full five, because a board that took everything and still fell is not a
        four-guess word. Click any heading to sort. Words nobody has met yet sit at the end of
        every column rather than pretending to be easy.</p>

        <div class="controls">
            <input type="search" id="q" placeholder="Find a word&hellip;" aria-label="Filter words" autocomplete="off">
            <label><input type="checkbox" id="onlyplayed"> Only words that have been played</label>
            <span id="count"></span>
        </div>

        <div class="scroller">
            <table id="t">
                <thead>
                    <tr>
                        <th class="s" data-k="w" aria-sort="none">Word</th>
                        <th class="s n" data-k="n" aria-sort="descending">Plays</th>
                        <th class="s n" data-k="n">1</th>
                        <th class="s n" data-k="n">2</th>
                        <th class="s n" data-k="n">3</th>
                        <th class="s n" data-k="n">4</th>
                        <th class="s n" data-k="n">5</th>
                        <th class="s n" data-k="n">Missed</th>
                        <th class="s n" data-k="n">Avg</th>
                    </tr>
                </thead>
                <tbody>
${tableRows(rows)}
                </tbody>
            </table>
        </div>

        <p style="font-size: var(--fs-2); color: var(--c-ink-5);">Updated ${esc(updated)}. The
        numbers come from finished games only and are recounted once a day.</p>

        <p><a href="/strategy.html">The strategy guide</a> works out which openers cover the most
        of this list. <a href="/">Play a word</a>.</p>
    </div>

    <script>
    (function () {
        // Sorting only. The rows are already in the markup, so a reader with
        // no JavaScript gets the whole table in its default order rather
        // than an empty box.
        var table = document.getElementById("t");
        var body = table.tBodies[0];
        var rows = [].slice.call(body.rows);
        var heads = [].slice.call(table.tHead.rows[0].cells);
        var q = document.getElementById("q");
        var only = document.getElementById("onlyplayed");
        var count = document.getElementById("count");
        var sortCol = 1, dir = -1;

        function val(row, i) {
            var c = row.cells[i], v = c.getAttribute("data-v");
            return heads[i].getAttribute("data-k") === "w" ? v : parseFloat(v);
        }
        function played(row) { return parseFloat(row.cells[1].getAttribute("data-v")) > 0; }
        function sort() {
            rows.sort(function (a, b) {
                // A word nobody has met sinks in BOTH directions. Sorting by
                // average ascending is "easiest first", and a -1 sentinel put
                // two thousand unplayed words at the top of it - the table
                // claiming the easiest words in the game were the ones with
                // no evidence at all. They are not easy or hard; they are
                // unknown, and unknown belongs at the bottom either way.
                // Numeric columns only. Sorting by Word means alphabetical,
                // and a reader who asked for A-Z and got the played words
                // first would reasonably call that broken.
                if (heads[sortCol].getAttribute("data-k") !== "w") {
                    var pa = played(a), pb = played(b);
                    if (pa !== pb) return pa ? -1 : 1;
                }
                var x = val(a, sortCol), y = val(b, sortCol);
                if (x < y) return -dir;
                if (x > y) return dir;
                // Ties break on the word, so the order is stable and the
                // same every time rather than whatever the sort happened to
                // do with 2,000 equal zeroes.
                return val(a, 0) < val(b, 0) ? -1 : 1;
            });
            var frag = document.createDocumentFragment();
            for (var i = 0; i < rows.length; i++) frag.appendChild(rows[i]);
            body.appendChild(frag);
            for (var h = 0; h < heads.length; h++) {
                heads[h].setAttribute("aria-sort", h === sortCol ? (dir === 1 ? "ascending" : "descending") : "none");
            }
        }
        function filter() {
            var needle = (q.value || "").trim().toUpperCase();
            var playedOnly = only.checked, shown = 0;
            for (var i = 0; i < rows.length; i++) {
                var r = rows[i];
                var hit = (!needle || r.cells[0].getAttribute("data-v").indexOf(needle) === 0)
                       && (!playedOnly || parseFloat(r.cells[1].getAttribute("data-v")) > 0);
                r.style.display = hit ? "" : "none";
                if (hit) shown++;
            }
            count.textContent = shown + (shown === 1 ? " word" : " words");
        }
        for (var i = 0; i < heads.length; i++) {
            (function (i) {
                heads[i].addEventListener("click", function () {
                    // A new column starts descending for numbers and
                    // ascending for the word, which is what each one is
                    // usually wanted in.
                    if (sortCol === i) dir = -dir;
                    else { sortCol = i; dir = heads[i].getAttribute("data-k") === "w" ? 1 : -1; }
                    sort();
                });
            })(i);
        }
        q.addEventListener("input", filter);
        only.addEventListener("change", filter);
        sort();
        filter();
    })();
    </script>

    ${furniture.tail}
</body>
</html>
`;
}
