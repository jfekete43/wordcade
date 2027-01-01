#!/usr/bin/env bash
# Hosted review deployment only. Never invokes the production deploy helper.
set -euo pipefail

readonly PROJECT="lexathon-staging"
readonly APP_ID="1:347856414246:web:faee9b6823f37b6958a8e7"
readonly ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly BUILD="$ROOT/.firebase/staging/$PROJECT"

prepare_only=0
case "${1:-}" in
  "") ;;
  --prepare-only) prepare_only=1 ;;
  *) echo "Usage: bash tools/deploy-staging.sh [--prepare-only]" >&2; exit 2 ;;
esac
if (( $# > 1 )); then echo "Unexpected arguments" >&2; exit 2; fi
for cmd in firebase node npm; do
  command -v "$cmd" >/dev/null || {
    echo "Missing $cmd. Use Firebase Cloud Shell or install and authenticate the Firebase CLI." >&2
    exit 1
  }
done
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) { console.error("Node 22+ required."); process.exit(1); }'

tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT

echo "=== Preparing isolated project: $PROJECT ==="
# Fetch the registered web app's public client config; never use service-account
# credentials, production config, or the repository's default project alias.
(
  cd "$tmp"
  firebase apps:sdkconfig WEB "$APP_ID" --project "$PROJECT" --out "$tmp/web-config.json" --non-interactive
)
node -e '
const fs = require("node:fs");
const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
if (c.projectId !== process.argv[2] || c.appId !== process.argv[3]) {
  console.error("Unexpected Firebase project or web app. Stopping."); process.exit(1);
}
' "$tmp/web-config.json" "$PROJECT" "$APP_ID"
cd "$ROOT"
node --test tests/staging-build.test.mjs
node tools/build-staging.mjs --config "$tmp/web-config.json"

cd "$BUILD"
node -e '
const fs = require("node:fs");
const rc = JSON.parse(fs.readFileSync(".firebaserc", "utf8"));
const expected = process.argv[1];
if (rc.projects?.default !== expected || !fs.existsSync("firebase.json")) {
  console.error("Unexpected deploy target. Stopping."); process.exit(1);
}
' "$PROJECT"
if (( prepare_only )); then
  echo "Staging build verified. No cloud resources deployed."
  exit 0
fi

echo "=== Installing dependencies for staging functions ==="
npm --prefix functions install
echo "=== Deploying Firestore rules, indexes and game functions to $PROJECT ==="
firebase deploy --project "$PROJECT" --config firebase.json --only firestore:rules,firestore:indexes,functions
echo "=== Creating a seven-day, unlisted review URL ==="
firebase hosting:channel:deploy review --project "$PROJECT" --config firebase.json --expires 7d
echo "=== Deployment finished. Open the preview URL printed above. ==="
echo "Use only test accounts. Firestore indexes may take a few minutes to finish building."
