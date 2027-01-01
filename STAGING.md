# Lexathon staging (isolated from the live site)

**Never deploy staging to `wordcade-387e8`, to the production custom domain, or to the repository's main branch.** The isolated staging review branch is `lexathon/staging`, based on the approved competitive arcade UI. Production continues to deploy from its original GitHub Pages setup.

## Option A — hosted staging for iPhone / other devices (recommended)

1. Create a **new Firebase project**, choosing a unique ID starting with `lexathon-staging` or `wordcade-staging`. Do not import production users, data, secrets or credentials. Enable Firestore (native mode, production rules, not open test rules), Firebase Authentication (Anonymous and Email/Password), and Hosting. For real Google login testing, enable Google separately in this test project. Cloud Functions deployment requires an enabled billing plan; have the owner explicitly review/approve billing and set a budget alert before deploying. No Discord or social API secrets are needed.
2. Register a Web app in the staging project. Save the public Firebase web SDK config object as JSON (not a service-account JSON key); for example:
   ```json
   {
     "apiKey": "<new staging project's web API key>",
     "authDomain": "<staging-project-id>.firebaseapp.com",
     "projectId": "<staging-project-id>",
     "appId": "<staging web app ID>",
     "messagingSenderId": "<staging sender ID>"
   }
   ```
3. Check out `lexathon/staging`. With Node 22+ and the Firebase CLI installed and authenticated, run:
   ```sh
   node tools/build-staging.mjs --config /path/to/staging-web-config.json
   ```
   The script validates the new project name, rejects the production identifier/API key, includes the actual redesigned frontend and game function source, and writes a separate bundle under `.firebase/staging/<staging-project-id>`. It never deploys. It strips production ad/analytics scripts, adds a distinct staging indicator and noindex, changes score and invite links to the staging origin, and omits administrative, shelved-mode, scheduled, or social-posting Cloud Function exports. No original backend files are changed.
4. **Verify the Firebase project ID** in both your Firebase Console and the build output. Substitute the exact new staging ID below, never use the default project. From the repo:
   ```sh
   STAGE=lexathon-staging-your-unique-suffix
   cd ".firebase/staging/$STAGE"
   # Confirm the generated project (must not be the production ID).
   cat .firebaserc
   npm --prefix functions install
   firebase deploy --project "$STAGE" --config firebase.json --only firestore:rules,firestore:indexes,functions
   firebase hosting:channel:deploy review --project "$STAGE" --config firebase.json --expires 7d
   ```
   Wait for composite Firestore indexes to finish building. The second command creates an expiring review URL. It is **not access-controlled**: someone who obtains the URL can open it, so use only artificial test accounts/test data. Do not announce or index it. If necessary, authorize the exact preview domain in staging Firebase Authentication's authorized domains. Keep the production domain out of staging's auth and hosting settings.
5. Open the returned preview URL on mobile and desktop. Do not use real production login credentials for staging tests (use distinct test credentials).

## Option B — local staging without a cloud project or billing

With Node 22+, Java (as required by the Firebase Emulator Suite), a Firebase CLI installation, and internet access for the initial SDK/emulator dependencies:

```sh
node tools/build-staging.mjs --emulator
cd .firebase/staging/demo-lexathon-staging
npm --prefix functions install
firebase emulators:start --project demo-lexathon-staging --config firebase.json --only auth,firestore,functions,hosting
```

Open http://localhost:5000 in a browser on the same computer. The generated web client connects explicitly to the auth, Firestore and Functions emulators on 127.0.0.1. The emulator UI is at http://localhost:4000. The demo project prefix prevents use of a real Google Cloud project. Unlike a visual mockup, this executes the actual existing Firebase callable game functions and Firestore rules. The emulators are localhost-only and intentionally not exposed to the internet. The separate hosted option is for testing on a phone. Use fresh demo credentials or anonymous login.

## Acceptance checklist

- **Guest:** Sprint landing starts with the first typed letter; a real staging/auth or emulated anonymous session is created. Reload halfway through a puzzle; the guess history resumes. Confirm network inspection never returns the answer before the final guess.
- **Account:** Register a new staging-only email/password account and verify profile stats per mode, score history, settings and shop/economy. Repeat with a separate guest session; verify account/guest records are separate from each other and from production.
- **Sprint/Marathon:** check real server grading, correct scores, frozen result, share links remaining on staging, live standings.
- **Stakes:** cash out, resume a run, and verify banking and profile data.
- **Clash:** two browser profiles or devices, ranked queue, private invitation link and room code, both score totals and momentum, timer, skips, win/forfeit, rating changes; verify scroll position at word advancement on a real phone.
- **Practice:** solo computer mode, five guesses, 2 skips, timer and 50-point miss penalty. Confirm no Firestore match record, new rating, currency or career stats.
- **Boards:** same-height rows and first-three gold/silver/bronze highlights, actual data and per-mode ranking.
- **Responsive:** 320/390px phone, desktop; dark/light theme; long handles/large scores, fixed navigation, no cutoff.
- **Isolation:** confirm every Firebase request targets the new project (or the local demo emulators). Confirm no live ad/analytics traffic, production share links, webhooks, admin routes or scheduled jobs.

Keep the review branch separate. Do not merge or deploy production until these checks are completed and the owner approves.
