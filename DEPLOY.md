# Deploying the Cloud Functions + Firestore rules

This covers `functions/`, `firestore.rules` and `firestore.indexes.json` — the
server-side pieces that
validate score/wallet/mmr instead of trusting the client. The static site
(`index.html`) is unaffected by any of this and keeps deploying however it
already does (e.g. GitHub Pages via `CNAME`).

---

## The everyday deploy (start here)

Most of the time this is all you need. The one-time setup is further down and
only matters on a machine that has never deployed before.

Open **Google Cloud Shell** — [shell.cloud.google.com](https://shell.cloud.google.com),
or the `>_` icon in the top-right of the Google Cloud console — with the
project set to `wordcade-387e8`. Then:

```bash
cd wordcade            # if it is not there: git clone https://github.com/jfekete43/wordcade.git
git pull origin main
firebase deploy --only firestore:indexes,firestore:rules,functions --project wordcade-387e8
```

**That order is deliberate.** Indexes build asynchronously and a query has no
index to use until its build finishes, so they go first. Rules are instant.
Functions take a few minutes and are the thing most likely to need a retry.

**Pull before you deploy.** Cloud Shell keeps its own copy of the repo, and it
does not update itself. Deploying a stale copy pushes old code back out over
the current one — this is the single easiest way to undo working changes.

To confirm the pull actually landed before deploying:

```bash
git log --oneline -1
```

That should match the newest commit on
[github.com/jfekete43/wordcade](https://github.com/jfekete43/wordcade/commits/main).

### Deploying only one piece

```bash
firebase deploy --only firestore:indexes --project wordcade-387e8  # indexes only
firebase deploy --only firestore:rules --project wordcade-387e8    # security rules only
firebase deploy --only functions --project wordcade-387e8          # cloud functions only
```

Rules and indexes deploy in seconds — but an index *build* runs in the
background afterwards and can take minutes on a collection with history in it.
Watch it in Firebase Console → **Firestore** → **Indexes**; a query whose index
is still building fails with `FAILED_PRECONDITION` until it goes green.
Functions take a few minutes to deploy.

### When a deploy is actually needed

| Changed file | Needs a deploy? |
| --- | --- |
| `index.html`, `words.js`, `privacy.html`, `terms.html` | **No** — GitHub Pages serves these straight from `main`, live within a minute of the push |
| `functions/index.js`, `functions/*.json` | **Yes** — `--only functions` |
| `firestore.rules` | **Yes** — `--only firestore:rules` |
| `firestore.indexes.json` | **Yes** — `--only firestore:indexes` |
| `tests/`, `tools/`, `DEPLOY.md` | **No** — never shipped anywhere |

### If it errors

- `Cloud Functions V2 regions are currently unreachable: us-central1` — a
  transient Google-side blip, nothing to do with the code. Run it again.
- Several functions fail with `Failed to make request` while others succeed —
  Cloud Functions API throttling, not a build error. Re-run the same command;
  it only redeploys what changed, so it costs nothing to retry.

  **Then test every function that was in the failed batch.** A retry that
  reports `Successful update operation` is not proof the function works. In
  2nd-gen each function is its own Cloud Run service, and `firebase deploy`
  only creates a new *revision* of it — so a service left half-created by the
  original failure keeps accepting deploys while 500-ing every single
  invocation. This cost days once: `startFfaMatch` looked deployed, took three
  more successful deploys, and failed every call throughout.

  The tell is a callable failing with a bare `internal` and no application
  message. Every deliberate rejection in this codebase carries its own code
  (`failed-precondition`, `permission-denied`, …) and `startFfaMatch` wraps
  unexpected throws with a real message, so a naked `internal` means the
  handler never ran at all.

  An update cannot fix it. Delete and redeploy, which forces a brand-new
  service and re-applies its invoker permissions from scratch:

  ```bash
  firebase functions:delete <name> --project wordcade-387e8 --force
  firebase deploy --only functions:<name> --project wordcade-387e8
  ```

  Safe for callables (stateless, recreated in seconds). For a background
  trigger it also means events in the gap aren't delivered — a few seconds at
  this traffic.
- `FAILED_PRECONDITION: The query requires an index` — the index deploy has
  landed but its build has not finished. Wait for it to go green in Firebase
  Console → Firestore → Indexes.
- `Error: Failed to authenticate` — run `firebase login --no-localhost` and
  follow the printed link.
- Anything else — the error text is usually specific; keep it, it is what
  someone would need to diagnose the problem.

---

## One-time setup

### Enable the Blaze plan

Cloud Functions requires Firebase's Blaze (pay-as-you-go) plan — Firestore
alone does not. This step needs to be done by the project owner in the
Console; no CLI command can do it on your behalf.

1. [console.firebase.google.com](https://console.firebase.google.com) →
   select **wordcade-387e8**.
2. Gear icon (bottom-left) → **Usage and billing** → **Modify plan**.
3. Select **Blaze**, attach a billing account, confirm.

A game at this scale should comfortably sit within Cloud Functions' free
monthly quota (2M invocations, 400K GB-seconds compute) — expect $0/mo
unless usage grows dramatically.

### Install the Firebase CLI and authenticate

```bash
npm install -g firebase-tools
firebase login
```

### Install function dependencies

```bash
cd functions
npm install
cd ..
```

### First deploy

```bash
firebase deploy --only firestore:indexes,firestore:rules,functions --project wordcade-387e8
```

All 20 functions should deploy successfully: `onRunCreated`,
`onMatchFinished`, `finishClashMatch`, `forfeitClashMatch`, `claimChallenge`,
`purchaseItem`, `changeUsername`, `refreshProfile`, `generateDailyPuzzle`,
`aggregateWordStats`, `startDailyGauntlet`, `guessDailyWord`,
`startSuddenDeath`, `guessSuddenDeathWord`, `resolveSuddenDeathTimeout`,
`joinFfaMatch`, `leaveFfaMatch`, `startFfaMatch`, `finishFfaMatch`,
`onFfaMatchFinished`.

Two of those are on a schedule rather than called by the game:
`generateDailyPuzzle` at 00:00 Eastern and `aggregateWordStats` at 01:30.

(If you are reading an older copy of this file with a smaller count, it was
written before Clash sudden-death, the Daily Puzzle, FFA or word-difficulty
tracking existed.)

Note: this repo's `firebase.json` intentionally has no `hosting` section
(the site is served via GitHub Pages, not Firebase Hosting) — running
`firebase deploy` without `--only` would try to deploy hosting too and is
not what you want here.

## Running the tests first (optional, and the same in Cloud Shell)

Cloud Shell has Node and Java, which is everything the emulator suite needs:

```bash
cd tests
npm install        # first time only
npm test           # rules + leaderboard + gauntlet + difficulty suites
cd ..
```

A non-zero exit means something is broken; deploying anyway is how a bad rule
reaches production.

## Verifying a deploy

- Play a round, cash out, buy a shop item, claim a challenge, change your
  handle — all should work exactly as before from the player's side.
- Firebase Console → **Functions** → a function → **Logs** should show
  invocations as you do those actions.
- Firebase Console → **Functions** → `aggregateWordStats` → **Logs**, after
  01:30 Eastern. It logs how many word samples it counted and how many it
  rejected. A handful of rejections is normal; a flood means something is
  sending junk.
- Firestore Console → a test user's `users/{uid}` doc → `wallet` /
  `careerBank` / `mmr` should only change *after* the corresponding
  in-game action completes (a brief delay is normal — it's now a network
  round-trip to a Cloud Function instead of an instant local write).

## Rolling back

If something goes wrong, the previous (client-writes-everything) rules and
code are just the previous git commit — `firebase deploy --only
firestore:rules` after checking out the prior commit restores the old
rules. There's no equivalent "roll back" for functions other than
re-deploying an older commit's `functions/` the same way; Cloud Functions
also keeps its own version history in the Console under each function if
you need to roll back without touching git.

### The functions runtime

`functions/package.json` pins which Node version Google runs the Cloud
Functions on:

```json
"engines": { "node": "22" }
```

Google retires runtimes on a schedule, and once one is decommissioned you
**cannot deploy functions at all** — which is a bad thing to find out when you
urgently need to ship a fix. The Firebase Console shows a deprecation banner on
the Functions page with the current date; check it occasionally rather than
trusting a note in here.

Bumping it is a one-line change plus `firebase deploy --only functions`. The
failure mode is safe: Firebase rejects an unsupported runtime at deploy time,
before changing anything, so a wrong version cannot half-deploy.

Before bumping, grep the functions for APIs the new major removed — Node 22
dropped `crypto.createCipher`/`createDecipher` among others. This codebase is
plain CommonJS requiring only the Firebase SDKs and local files, so there was
nothing to change for 20 -> 22.

## One command (and deploying from a phone)

```bash
cd ~/wordcade && bash tools/deploy.sh
```

That pulls, deploys indexes then rules then functions, and then offers the weekly-board
backfill and the old-match sweep one at a time, showing you a dry run of each
before it asks. It stops at the first failure and nothing destructive happens
without a y.

```bash
bash tools/deploy.sh --deploy   # deploy only, skip the data steps
bash tools/deploy.sh --yes      # no prompts
```

**On a phone this is the only practical route**, because Cloud Shell's web
terminal will not let you paste — it reads keystrokes through a hidden textarea
the browser refuses to let scripts read from the clipboard. The script exists so
that a full deploy is one short line you can thumb in rather than five long ones.

The first time (the script has to exist in your clone before you can run it):

```bash
cd ~/wordcade && git pull origin main && bash tools/deploy.sh
```

Every time after, the script does its own pull.

**Keep the tab in the foreground.** Cloud Shell drops the session when a mobile
browser backgrounds it, and the functions step takes a few minutes. If it does
drop, nothing is broken — run it again; anything already current is skipped.

To save typing it at all, once:

```bash
echo "alias dep='cd ~/wordcade && bash tools/deploy.sh'" >> ~/.bashrc
```

Then it is just `dep`. Cloud Shell's home directory persists, so that survives.

## Analytics

Two of them, doing different jobs.

**Cloudflare Web Analytics** counts visits. It is cookieless, so it needs no
consent and runs for everyone — including the majority who decline the banner.
This is the number you can actually trust.

**Google Analytics** (`G-74FPWNG390`, the property already linked to the
Firebase project) shows where people arrive from. It sets cookies, so it runs
only for visitors who accept.

### How consent works

`consent.js` is loaded by every page and does all of it: Consent Mode v2
defaults, the banner, the remembered choice, and the Google tag.

**Nothing reaches Google before a yes.** The consent defaults are queued into
`dataLayer`, which is a local array and no network at all, and `gtag.js` is
only injected once consent has been given — this visit or a previous one.
Decline and it is never loaded.

Google's own Consent Mode pattern is to load the tag immediately with consent
denied and collect cookieless pings. That is defensible, and it is what a
certified CMP will do here when AdSense arrives. "A declined visitor is not
contacted at all" is the version that needs no argument, and this site can
afford it.

The choice lives in `localStorage` under `wordcade_consent`. Clearing site
data asks again.

### Changing it

The measurement ID is one constant at the top of `consent.js`. To turn GA off
entirely, delete the `<script defer src="/consent.js">` line — `tests/docs-consistency`
will then fail until the privacy policy stops claiming it, which is the point.

**No deploy is involved** — these are static pages, live within a minute of the
push.

### Sixty pages carry this

Seven static pages, the Trifecta archive index, fifty-two generated archive
days, and the shared `head()` in `tools/gauntlet-archive-render.mjs` for any
built later. They carry one line each rather than a copy of the banner, which
is the whole reason `consent.js` is a file: sixty copies is sixty chances for
one of them to say something the policy does not.

`tests/docs-consistency` fails if any page carrying the Cloudflare block is
missing `consent.js`, if the privacy policy stops naming either tracker, or if
the consent defaults stop being denied.

### What it does not cover

Gameplay. How many people finished the Daily Puzzle, how far runs get, which
modes get played — all of that is already in Firestore, and a query over your
own data answers it better than event tracking would. This is only for
acquisition: how many people arrived, and from where.

### Before AdSense

The banner here is hand-written, which is fine for Analytics. **It is not
enough for AdSense.** Google has required a *certified* CMP for publishers
serving ads to EEA/UK traffic since January 2024, and the certified list is
Google's to decide. When you apply, the banner gets replaced by a certified
CMP, and that CMP takes over the Consent Mode signals `consent.js` sets today.

The groundwork is done either way: all four Consent Mode v2 signals
(`ad_storage`, `ad_user_data`, `ad_personalization`, `analytics_storage`) are
already declared and already default to denied, which is the part reviews
usually find half-wired.

Re-check Google's current publisher requirements when you actually apply.

## Discord digests

Two schedules, one habit:

- **`postDailyDigest`** posts yesterday's Sprint top ten every morning at
  **9:10 Eastern**, naming the day's puzzle number and the answer word.
- **`postWeeklyDigest`** posts the Marathon top ten **Monday at 9:10
  Eastern**, for the week that just ended — place, player, words finished and
  score. No answer list: twenty words is a wall of bold text above the thing
  people came to read.

Yesterday and last week, never today, and that is the whole design: a morning
post about today would be three people deep and wrong by lunchtime, while a
finished period's standings are final and its answers are spent. A period
nobody played posts nothing — a daily "nobody played" message is a daily
reminder that nobody played.

**The Marathon digest uses `DISCORD_TRIFECTA_WEBHOOK`**, which is not a typo.
It is the same webhook URL you set by hand when the Trifecta had the daily
slot; the Trifecta is closed and Marathon inherited the channel. Renaming the
secret would mean setting it again for nothing.

### Making the webhooks

In Discord, on a server you administer:

1. **Server Settings → Integrations → Webhooks → New Webhook**.
2. Pick the channel it posts to, name it (the post overrides the name with
   "Lexathon" anyway), and **Copy Webhook URL**.
3. Do it twice if you want Sprint and Marathon in separate channels. The
   same URL in both secrets puts them in one channel.

**More than one server.** A webhook belongs to one channel in one server, so a
second community needs its own webhook made the same way — not a second
schedule. Either secret can hold several URLs, separated by spaces, newlines or
commas, and the digest goes to all of them:

```
https://discord.com/api/webhooks/111/aaa
https://discord.com/api/webhooks/222/bbb
```

The day's board is read and rendered once however many channels it reaches,
and each channel claims its own day — so a webhook that has been deleted, or a
server that is down, costs that one channel its post rather than everyone
else's.

The URL looks like `https://discord.com/api/webhooks/<id>/<token>`. Anyone
holding it can post into that channel as the game, which is why these are
secrets rather than constants in the source.

### Setting them

```bash
cd ~/wordcade
firebase functions:secrets:set DISCORD_SPRINT_WEBHOOK
firebase functions:secrets:set DISCORD_TRIFECTA_WEBHOOK
firebase deploy --only functions
```

Each command prompts for the value and reads it from stdin — paste the URL (or
all of them, one per line) and press enter. The first one may also ask to enable the Secret Manager API.

**Both secrets have to exist before the deploy**, even if you only want one
digest: `defineSecret` fails the deploy for a secret that is not there. To park
one, set it to the literal `off` — anything that is not a Discord webhook URL
is skipped with a line in the log rather than POSTed to.

### Checking it worked

```bash
firebase functions:secrets:access DISCORD_SPRINT_WEBHOOK
firebase functions:log --only postDailyDigest
```

The log says one of four things per mode: nowhere to post, no runs,
already posted, or posted. Nothing is scheduled before 9:10 the next morning,
so the first run is the morning after the deploy.

A retried schedule cannot post twice: each digest claims
`digestPosts/{mode}_{key}_{channel}` before POSTing, and releases the claim only if the
POST fails — so a Discord outage costs that day's post rather than every future
one. The collection is server-only in `firestore.rules`.

Changing a webhook later is the same `functions:secrets:set` command followed
by a functions deploy; the running functions hold the old value until they are
redeployed.

## X (Twitter) posts

The same two boards, on X. The schedules are the same two functions — one read
of the standings, rendered once for Discord and once for X — so there is no
third schedule and nothing new to keep running.

```
🕹️ Lexathon Sprint #6 · Nov 7

🥇 JFEKETE 41.2s · 500
🥈 WORDNERD_22 1:12.4 · 250
🥉 ALICE 1:35.1 · 250
4. BOBBY 1:58.0 · 150
5. CARO 3:24.6 · 50

Word: CRANE
```

Top five rather than ten: five is what fits a post alongside a header, and
the sixth name was never the reason anyone clicked.

### The free way: a draft you paste yourself

A post typed into the box by a person is not an API request, so it is not
billed — no developer account, no credits, and **no URL surcharge**. That is
the whole reason this exists: hand-posting is the only way to get the link
in front of people for nothing.

Both schedules write a ready-to-paste draft every time they run, whatever
else is or is not configured. It needs no setup to be *written* — only to be
*read*.

Each draft is the board, the link, and `#lexathon #wordle` on the last line.
The tags are in `TWEET_TAGS` in `functions/index.js`; a hashtag is not a URL,
so they cost nothing on the metered path either.

**It does not touch Discord.** The webhooks go to channels other people
read, and a "paste this into X" note belongs on an admin screen. The drafts
go to a `adminDrafts` collection that `firestore.rules` closes to every
client, including yours.

To read them, set the one address allowed to:

```bash
cd ~/wordcade
```
```bash
firebase functions:secrets:set ADMIN_EMAIL
```
```bash
firebase deploy --only functions:getDrafts
```

Then open **https://lexathon.gg/#admin** signed in with that account. The
last ten drafts, each with a COPY button.

Nothing links to `#admin` — there is no point showing a door to people who
cannot walk through it — but the hash is not what keeps them out.
`getDrafts` is: it compares the caller's **verified** email against
`ADMIN_EMAIL` and is the only route to the collection. An unverified address
on a token is a claim the provider never checked, so it is refused too.

If `ADMIN_EMAIL` is unset, nobody gets in — including you. It fails closed.

### It costs money
### It costs money

X retired its free tier in February 2026. Posting now runs on **prepaid
credits**, billed per request:

| | per post | a year of posts |
|---|---|---|
| post with no URL in the text | ~$0.015 | ~$6 |
| post containing a URL | ~$0.200 | ~$85 |

A daily Sprint post plus a weekly Marathon post is about 420 posts a year,
which is where those yearly figures come from. **Check the current rates
before you load credits** — X has repriced this twice.

That thirteenfold gap is why the link is a switch. `X_LINK` in
`functions/index.js` ships as `""`: the posts carry no URL, and readers reach
the game through the link in the account's bio. Setting it to
`"https://lexathon.gg"` puts the link in every post and moves you to the
expensive rate.

Nothing else in a post can become a URL by accident. Handles are filtered to
letters, digits, underscore, hyphen and spaces, so a player cannot put a
domain in their name — which is what makes the cheap rate reliable rather
than merely usual.

### Getting the four keys

On [developer.x.com](https://developer.x.com), signed in as the account that
should do the posting:

1. Create a project and an app.
2. **User authentication settings** → set **App permissions** to **Read and
   write**. Do this first.
3. **Keys and tokens** → copy the **API Key** and **API Key Secret**.
4. On the same page, **generate** the **Access Token and Secret**.

**Step 2 before step 4.** An access token generated while the app was
read-only stays read-only, and posting fails with a `403` whose message does
not mention permissions. If that happens, regenerate the token — changing the
app setting afterwards does not upgrade a token already issued.

### Setting them

```bash
cd ~/wordcade
```
```bash
firebase functions:secrets:set X_API_KEY
```
```bash
firebase functions:secrets:set X_API_SECRET
```
```bash
firebase functions:secrets:set X_ACCESS_TOKEN
```
```bash
firebase functions:secrets:set X_ACCESS_SECRET
```
```bash
firebase deploy --only functions:postDailyDigest
```
```bash
firebase deploy --only functions:postWeeklyDigest
```

**These four are not `defineSecret` params**, deliberately. A declared
secret has to exist before a deploy will succeed, which would have made both
digest functions undeployable until four unused secrets were created by
hand. They are read from the environment instead: unset means parked, which
is the shipped state. To switch automated posting on, create the four
secrets and add them to the `secrets:` array of `postDailyDigest` and
`postWeeklyDigest`. Any one of them unset
or `off` parks the posting with a line in the log, and the Discord digests
carry on untouched.

### Checking it worked

```bash
firebase functions:log --only postDailyDigest
```

`tweet sprint <date> -> x: posted`, or the reason it did not. The first run is
9:10 the morning after the deploy.

A retried schedule cannot post twice: the X post claims
`digestPosts/{mode}_{key}_x` before it goes out, beside the per-channel claims
the Discord digests take, and releases it only if the post fails. That matters
more here than it does on Discord — a duplicate there is embarrassing, and a
duplicate here is embarrassing and billed.

## Essential Contacts (who Google emails about this project)

Google asked for these to be reviewed. Nothing breaks if they are not set, but
there is one real gap, so it is worth the two minutes.

With no Essential Contacts configured, Google falls back to IAM roles, and the
fallback differs by category:

| Category | Falls back to |
| --- | --- |
| Technical, Product updates, Suspension | Project Owners |
| Security | **Organization** Administrators |
| Billing, Legal | Billing Account Administrators |

Technical already reaches the project owner, so most of it is covered. Security
is the gap: a Firebase project under a personal Google account has no Cloud
Organization, so that fallback has nobody to find, and security advisories are
the last category to let go quietly.

See what is set now:

```
gcloud essential-contacts list --project=PROJECT_ID
```

Add yourself for everything:

```
gcloud essential-contacts create --email=YOUR_EMAIL --notification-categories=all --project=PROJECT_ID
```

The same thing lives in the console under Essential Contacts, if that is
easier than Cloud Shell. Reach it by typing the console address rather than
following a link in the email: a message telling you to go and change account
settings is the exact shape phishing takes, even when it is genuine, and
navigating there yourself means never having to judge which it is.

The "use a group alias rather than a personal address" advice in Google's
email is aimed at companies with staff turnover. For one person, your own
address is the right answer.

## A Stakes board to post

Two halves, because they need opposite things: reading the board needs
credentials and no browser, drawing it needs a browser and no credentials.
Read it where the keys are, draw it where Chromium is.

```
node tools/stakes-top.mjs > board.json
```

That prints the Hall of Fame's own query &mdash; `bestRunScore` descending off
`/users`, the same one the game runs &mdash; as JSON. `--board=week` gives This
Week's Best instead, and `--top=N` changes the depth.

```
node tools/build-stakes-card.mjs --data=board.json
```

1200x675 at 2x, which is the 16:9 X shows in a timeline without cropping it.
`--top=5` for a shorter board, `--out=` to put it somewhere else, `--title=`
to override the heading, `--as-of=none` to drop the date in the footer.

It refuses rather than drawing a board that would be wrong: rows out of
order, a row missing a name or a score, a name too long for its row, or a
layout that has outgrown 675px. It also has no sample data and no default for
`--data`, because a picture of a leaderboard is read as a record of one and a
placeholder that escaped into a post would be a fabricated claim about real
players. If you have the board on screen rather than in a terminal, hand it a
file of your own:

```
[{"name":"SOMEONE","score":3850,"when":"12/2/2026"}]
```

`tests/stakes-card.test.mjs` runs each of those refusals for real.

## The word list

`words.js` is the source of the dictionary and the only file to edit by hand.
It holds two lists between backticks:

- **`rawAnswers`** — the words that can BE the puzzle, in Sprint, Marathon,
  Stakes, Clash and the Trifecta alike.
- **`rawGuesses`** — everything else a player is allowed to type.

A word in `rawGuesses` is accepted as a guess but is never the answer, which is
how a word stays playable without ever being what someone has to find. Moving a
word between the two lists is the whole mechanism; **deleting** it from
`rawAnswers` without adding it to `rawGuesses` makes it untypeable, because the
client builds its accepted set as answers + guesses.

Two generated files have to be rebuilt after any change, in this order:

```
node tools/build-words-json.mjs
```

```
node tools/build-word-difficulty.mjs
```

The first copies both lists to `functions/words.json`, which is what the Cloud
Functions validate guesses and pick words from. The second rewrites
`functions/word-difficulty.json`, the 0-to-1 score the Sprint and Marathon
draws rank by — and it has to run second, because difficulty is partly a count
of near neighbours *within the answer list*, so removing a word changes the
scores of the words around it.

Then deploy, or the server keeps the old list:

```
firebase deploy --only functions
```

The client half needs no deploy — `words.js` ships with the page.

`tests/word-lists.test.mjs` fails if the three files disagree, if a word ends up
in both lists, or if a word that left `rawAnswers` did not land in
`rawGuesses`. Run it before deploying.

A word already drawn stays drawn: `sprintPuzzles/{date}` and
`marathonPuzzles/{week}` are written once, when first asked for. Today's Sprint
and the current week's Marathon are therefore unaffected by a list change — the
next ones are drawn from the new list.

## Arcade Handle screening

A handle is the last free text a stranger can put in front of you, and the most
exposed text in the game: leaderboard, live feed, match cards, FFA standings,
and the **static Daily Puzzle archive pages**, which are committed to the repo and
listed in `sitemap.xml`. `runs` documents also store `username` denormalised, and
both the leaderboard and the archive read it from there — so a slur that gets
through is published to a page search engines index, and **a rename does not
retract it**. That is why this screens at the door rather than relying on reports.

Two doors, both covered, and they are the complete set (firestore.rules lets a
client update nothing but `equipped` on its own profile):

| door | what happens |
| --- | --- |
| `changeUsername` | rejected outright, and the player is told to choose another |
| `onUserProfileCreated` | the seeded handle is replaced with `PLAYER####` |

The second exists because a new profile's handle is written by the client, derived
from the Google display name, so it never passes through `changeUsername`.

**Both are Cloud Functions, so this needs a functions deploy:**

```bash
firebase deploy --only functions
```

The filter is server-side only, deliberately: the term list never ships to a
browser.

### Adding terms

Terms live base64-encoded in `functions/handle-terms.json`. That is obfuscation,
not security — the point is that a public repository should not contain a
greppable list of slurs, which is unpleasant in itself and doubles as a list of
what to work around. You never need the original terms to add more:

```bash
printf 'newterm\n' | node tools/hash-handle-terms.mjs --add
node tools/hash-handle-terms.mjs --list     # review what is stored, decoded
node tools/hash-handle-terms.mjs --audit    # dictionary words the screen refuses
```

**Run `--audit` after any change.** It screens the game's own 12,972-word
dictionary and prints every word refused. Anything innocent in that list belongs
in `EXCEPTIONS` in `functions/handle-filter.js`. `tests/handle-filter` asserts the
count, so a new term will fail the suite until you have looked.

### How matching works

A handle is lowercased, leetspeak is mapped (`n1gg3r`), and everything but a-z is
dropped (`s.l.u.r`). Each term becomes a regex whose every letter may repeat, so
`niiiggerrr` matches while a word one letter short does not. Terms of four
letters or more match anywhere (`xXslurXx` is how one is usually built); shorter
terms match only the whole handle, so three letters cannot ban every handle
containing them. `EXCEPTIONS` masks innocent words that still collide, so `spicy`
passes while `spicyspic` does not.

The first version collapsed repeated letters and matched substrings instead. That
refused 17 dictionary words, six of them innocent, and merged the slur with the
**country Niger** — which no exception list can separate, since both collapse to
the same string. Do not reintroduce collapsing.

## Match cleanup (`matches`)

Match documents were never cleaned up. Only two things ever deleted one — a
host abandoning a lobby, and the client clearing its own stale `waiting` rooms
on the way into matchmaking — so every match that was actually **played** stayed
in Firestore for good, with its chat inside it, in a collection any signed-in
account can read (matchmaking has to query for open lobbies).

The daily **Daily maintenance** workflow now deletes matches older than 24
hours, in the same job as the Daily Puzzle archive and using the same
`FIREBASE_SERVICE_ACCOUNT` secret. **No Firebase deploy is involved** — but the
`createdAt` field it ages matches by does need the rules deployed, see below.

### Why 24 hours

A match's useful life is minutes: the lobby wait, a race of at most seven
minutes, the end modal, and the rematch hop (the guest follows `rematchMatchId`
off the *finished* doc, so the doc has to outlive the match). 24 hours leaves
room for all of that and for looking into a same-day complaint, and it is the
number `privacy.html` states. It lives in `tools/match-cleanup.mjs` as
`DEFAULT_RETENTION_HOURS`; `tests/docs-consistency` fails if the two drift.

### What it ages matches by

`createdAt`, which the client writes as a `serverTimestamp()` and
`firestore.rules` pins to `request.time`. That pin is the point: an age taken
from a client clock could be wrong in the direction that deletes a match
somebody is still playing, and a client that writes the far future would get a
match that never expires. The rules also stop either participant moving it
afterwards.

**This means the rules must be deployed before the cleanup does anything
useful**, and after they are, a match cannot be created without it:

```bash
firebase deploy --only firestore:rules
```

### The one-off legacy sweep

Matches created before `createdAt` existed have no timestamp, so the recurring
job leaves them alone — it never guesses at a live match's age. Clear the
backlog once, by hand, from Cloud Shell:

```bash
cd ~/wordcade && git pull origin main
npm install --no-save firebase-admin
node tools/cleanup-matches.mjs --legacy --dry-run   # look first
node tools/cleanup-matches.mjs --legacy
```

`--legacy` deletes timestampless docs that are `finished` or still `waiting`,
and `playing` ones whose deadline is more than the retention window past. A
`playing` doc with no deadline at all is left alone rather than guessed at, so a
handful may survive the sweep; they will be the last of them, since every match
created from now on carries a `createdAt`.

### Cost

One `matches` read per document per day, and one delete per expired match.
Deletes go out in batches of 500, which is Firestore's cap on a write batch.


## The Clash ladder (one-off)

The Clash leaderboard is `users` ordered by `mmr`, and Firestore's `orderBy`
leaves out documents that do not carry the ordered field. That is how the FFA
board has only ever listed players holding an `ffaMmr`. Clash instead seeded
`mmr: 1000` onto every profile at creation, so every account that had ever
opened the page was on the ladder at the base rating — a hundred rows of ties
with the actual players mixed in among them.

Worse than cosmetic: the base-rating block fills the 100-row limit from the top
down, so once there are more than a hundred accounts, every player who has
dropped **below** 1000 is pushed off the board entirely.

The fix is in three parts, and the first two deploy with everything else:

* `onMatchFinished` writes `mmr` only for a **public** match, which makes that
  the one thing that ever creates the field.
* `refreshProfile` deletes an untouched `1000` from any profile with no Clash
  record, so every returning player is cleaned up at sign-in.
* this sweep, for the accounts that never come back.

```bash
cd ~/wordcade && git pull origin main
npm install --no-save firebase-admin
node tools/clear-unranked-clash-mmr.mjs --dry-run   # look first
node tools/clear-unranked-clash-mmr.mjs
```

It only reads profiles sitting on exactly 1000, and only clears the ones whose
Clash record is 0-0-0. A player who has played and happens to be back at the
base rating keeps it, as does anyone whose only matches were private — those
move the record but not the rating. It is idempotent; a second run finds
nothing.

Run it **after** the functions deploy, not before: until the new
`onMatchFinished` is live, the old one re-mints a rating on the next private
match.

Unranked players still *play* at 1000 — that is what `calculateEloChange` reads
them as. The Profile screen says `Unranked` rather than showing a position on a
board they are not on, the same as the FFA panel beside it.

## The Trifecta board (one-off)

The Hall of Fame's Trifecta tab is `users` ordered by `bestGauntletScore`: each
player's best single score on that mode, ever. The mode was ten words, then
seven, and is now three — and the scale went with it. Ten words pay up to 5,000
and three pay up to 1,500, so the top of that board was held for good by scores
nobody can match. A new player cannot reach the top of a board they are allowed
to see, which is worse than an empty one.

```bash
cd ~/wordcade && git pull origin main
npm install --no-save firebase-admin
node tools/reset-trifecta-best.mjs --dry-run   # look first
node tools/reset-trifecta-best.mjs
```

It **deletes** the field rather than zeroing it, for the same reason the Clash
sweep above does: `orderBy` leaves out documents that lack the ordered field, so
a cleared player is off the board until they set a real three-word best.
Zeroing would fill the top hundred with players tied at nothing.

It is precise about which bests go. `bestGauntletDate` records the day each best
came from, so a best already set on or after `TRIFECTA_EPOCH` is a three-word
score and is kept; a stored best with no date at all predates the field that
records one and goes. The epoch is in four files — `index.html`,
`functions/index.js`, `tools/gauntlet-archive-render.mjs` and the sweep itself —
and `tests/hall-of-fame` fails if they disagree, because a sweep run against a
different day would either wipe a legitimate score or leave an unbeatable one.

It is idempotent; a second run finds nothing. Nothing needs deploying with it —
the server already stamps `bestGauntletDate` on every new best.

## The Daily Puzzle archive (`/gauntlet/`)

Static pages, one per finished Daily Puzzle, built from Firestore and committed
to the repo. GitHub Pages serves them — **no Firebase deploy is involved**.

### One-time setup

1. Create a service-account key in Firebase Console → Project Settings →
   Service accounts → **Generate new private key**.
2. Paste the whole JSON into a GitHub repo secret named
   `FIREBASE_SERVICE_ACCOUNT` (Settings → Secrets and variables → Actions).
3. Settings → Actions → General → Workflow permissions → **Read and write**,
   so the daily job can commit what it builds.

### The first backfill

Run it once by hand from Cloud Shell, where you are already authenticated:

```bash
cd ~/wordcade && git pull origin main
npm install --no-save firebase-admin
node tools/build-gauntlet-archive.mjs --all --dry-run   # look first
node tools/build-gauntlet-archive.mjs --all
git add gauntlet sitemap.xml && git commit -m "Backfill Daily Puzzle archive" && git push
```

### Which days get a page

A day nobody finished renders as ten words and "Nobody finished this one",
and it can never improve — a past Daily Puzzle cannot be played retroactively,
so its run count is final once the day ends. Those pages stay thin forever,
so **days with no finishers are skipped by default**.

`--min-players=N` changes the bar; `--min-players=0` publishes everything.
Raising it later and re-running with `--all` deletes the pages that no
longer qualify, so the hub and sitemap stay in step:

```bash
node tools/build-gauntlet-archive.mjs --all --min-players=3 --dry-run
```

Pruning only happens on `--all`, because only a full run knows the whole
set. And a full run that built *nothing* against a non-empty archive
refuses rather than deleting it — a transient Firestore failure looks
exactly like "no day qualifies", and only one of those should wipe the
archive.

After that the `Build Daily Puzzle archive` workflow runs daily at 07:30 UTC and
commits yesterday's page by itself. `--all` is also available from the
Actions tab (Run workflow → tick "Rebuild every past day") if a template
change means every page needs regenerating.

### The rule that matters

The generator will not publish a date unless it is strictly before today in
**Eastern** time, because today's answers are still live. That check is in
`tools/gauntlet-archive-render.mjs` (`isPublishable`) and is covered on both
DST transition days by `tests/gauntlet-archive-pages.test.mjs`. If you ever
change the scheduling, do not weaken it — a mistimed run should produce
nothing, which it does.

### Cost

Per day: one `dailyPuzzles` read, one `runs` query, and one `dailyAttempts`
read per player who finished. No collection-group query, so no extra index.
