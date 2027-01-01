#!/usr/bin/env node
// Generate an isolated, deployable Firebase staging bundle. No network calls,
// cloud credentials, writes to firebase.json, or deploys occur in this script.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROD = "wordcade-387e8";
const DEMO = "demo-lexathon-staging";
const safeProject = /^(?:lexathon|wordcade)-staging(?:-[a-z0-9]+)*$/;

// Deploy the actual game functions and database triggers, without administrative,
// social-posting or scheduled jobs. Sprint and Marathon generate lazily on start.
const GAME_FUNCTIONS = [
  "onRunCreated", "onMatchFinished", "finishClashMatch", "forfeitClashMatch",
  "claimChallenge", "purchaseItem", "changeUsername", "refreshProfile", "onUserProfileCreated",
  "onEquippedChanged", "startSprint", "guessSprintWord", "startMarathon",
  "guessMarathonWord", "startSuddenDeath", "guessSuddenDeathWord",
  "resolveSuddenDeathTimeout"
];

function configFor(raw, emulator) {
  if (emulator) return {
    apiKey: "demo-staging-key", authDomain: DEMO + ".firebaseapp.com",
    projectId: DEMO, appId: "1:1234567890:web:abcdef",
    messagingSenderId: "1234567890"
  };
  const projectId = raw?.projectId;
  if (typeof projectId !== "string" || projectId === PROD || !safeProject.test(projectId) ||
      projectId.length > 30) {
    throw new Error("Use a new lexathon-staging[-suffix] or wordcade-staging[-suffix] Firebase project, never the production project.");
  }
  if (raw.authDomain !== projectId + ".firebaseapp.com" ||
      typeof raw.apiKey !== "string" || !raw.apiKey.startsWith("AIza") ||
      typeof raw.appId !== "string" || !/^1:[0-9]+:web:[a-f0-9]+$/i.test(raw.appId) ||
      String(raw.messagingSenderId) !== raw.appId.split(":")[1] ||
      (raw.storageBucket && ![projectId+".appspot.com",projectId+".firebasestorage.app"].includes(raw.storageBucket))) {
    throw new Error("Provide the web app SDK config from that staging Firebase project. Check its auth domain, app ID, sender ID, bucket and project ID.");
  }
  // Only the browser's public SDK identifiers. Do not collect service-account
  // keys, OAuth credentials, analytics measurement IDs, admin or webhook secrets.
  const config = {
    apiKey: raw.apiKey, authDomain: raw.authDomain, projectId,
    appId: raw.appId, messagingSenderId: String(raw.messagingSenderId)
  };
  if (raw.storageBucket) config.storageBucket = raw.storageBucket;
  if (JSON.stringify(config).includes(PROD)) throw new Error("Production identifiers are prohibited in staging config.");
  return config;
}

function replaceOnce(s, needle, replacement, label) {
  const matches = Array.from(s.matchAll(needle));
  if (matches.length !== 1) throw new Error("Expected one "+label+"; found "+matches.length+". Review the source before staging.");
  return s.replace(needle, () => replacement);
}
function sanitizeHTML(html, origin) {
  // No production ad impressions, behavioral analytics or search indexing.
  html = html.replace(/<script\b[^>]*\bsrc=["'][^"']*(?:googlesyndication\.com|googletagmanager\.com|cloudflareinsights\.com|\/consent\.js)[^"']*["'][^>]*>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<meta\b[^>]*\bname=["'](?:robots|google-site-verification)["'][^>]*>/gi,"");
  html = html.replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi,"");
  html = html.replace(/<head>/i,'<head>\n    <meta name="robots" content="noindex, nofollow, noarchive">');
  html = html.replaceAll("https://lexathon.gg",origin);
  // The originating URL may be a temporary Hosting preview channel.
  html = html.replace(/<title>(.*?)<\/title>/i,"<title>$1 · STAGING</title>");
  return html;
}

export function buildStaging({ raw, emulator = false, root = ROOT } = {}) {
  const config = configFor(raw, emulator);
  const projectId = config.projectId;
  const origin = emulator ? "http://localhost:5000" : "https://" + projectId + ".web.app";
  const out = path.join(root, ".firebase", "staging", projectId);
  const pub = path.join(out,"public");
  const originalIndex = fs.readFileSync(path.join(root,"index.html"),"utf8");
  const prodKey = originalIndex.match(/apiKey:\s*"([^"]+)"/)?.[1];
  if (!prodKey) throw new Error("Cannot identify production configuration; stop for review.");
  if (config.apiKey === prodKey) throw new Error("Staging cannot reuse the production API key.");
  if (!originalIndex.includes(PROD)) throw new Error("Expected production source project not found; stop for review.");
  const requiredSourceFiles = ["index.js","package.json","handle-filter.js","handle-terms.json","words.json","word-difficulty.json"];
  const functionsSource = fs.readFileSync(path.join(root,"functions/index.js"),"utf8");
  for (const name of GAME_FUNCTIONS) {
    if (!functionsSource.includes("exports."+name+" =")) throw new Error("Missing required game function: "+name);
  }

  let index = sanitizeHTML(originalIndex, origin);
  index = replaceOnce(index,/const firebaseConfig\s*=\s*\{[\s\S]*?\};/g,
    "const firebaseConfig = "+JSON.stringify(config,null,4)+";", "Firebase web config");
  index = replaceOnce(index,/const SHARE_URL_SITE\s*=\s*"[^"]+";/g,
    'const SHARE_URL_SITE = window.location.origin;', "invite URL");
  index = replaceOnce(index,/const SHARE_URL_SCORE\s*=\s*"[^"]+";/g,
    'const SHARE_URL_SCORE = window.location.origin + "/play/";', "score URL");
  index = replaceOnce(index,/^<body>[ \t]*\r?$/gim,
    '<body>\n<div role="status" style="width:min(460px,100%);padding:8px 10px;background:#6948c4;color:white;text-align:center;font:600 13px/1.4 system-ui;border-radius:9px;margin:0 0 12px;">STAGING ONLY · test accounts and scores · not the live game</div>', "body");
  if (emulator) {
    index = replaceOnce(index, /import \{ getAuth, /g, "import { connectAuthEmulator, getAuth, ", "auth SDK import");
    index = replaceOnce(index, /import \{ getFirestore, /g, "import { connectFirestoreEmulator, getFirestore, ", "Firestore SDK import");
    index = replaceOnce(index, /import \{ getFunctions, /g, "import { connectFunctionsEmulator, getFunctions, ", "Functions SDK import");
    index = replaceOnce(index, /const cloudFunctions = getFunctions\(app\);/g,
      'const cloudFunctions = getFunctions(app);\n'+
      '        connectAuthEmulator(auth, "http://127.0.0.1:9099");\n'+
      '        connectFirestoreEmulator(db, "127.0.0.1", 8080);\n'+
      '        connectFunctionsEmulator(cloudFunctions, "127.0.0.1", 5001);',
      "emulator connections");
  }
  // Never enable real trackers, data or production-origin invite links.
  for (const forbidden of [PROD,prodKey,"https://lexathon.gg","src=\"https://pagead2.googlesyndication","src=\"https://static.cloudflareinsights","src=\"/consent.js"]) {
    if (index.includes(forbidden)) throw new Error("Staging isolation check failed for "+forbidden.slice(0,24));
  }
  for (const file of ["firestore.rules","firestore.indexes.json",...requiredSourceFiles.map(f=>"functions/"+f)]) {
    if (!fs.existsSync(path.join(root,file))) throw new Error("Required source missing: "+file);
  }

  // Write only into an ignored, project-specific generated directory. Rebuild
  // child public/function folders to prevent stale or unlisted files leaking.
  fs.rmSync(pub,{recursive:true,force:true}); fs.rmSync(path.join(out,"functions"),{recursive:true,force:true});
  fs.mkdirSync(pub,{recursive:true}); fs.mkdirSync(path.join(out,"functions"),{recursive:true});
  const assets = ["words.js","sw.js","site.webmanifest","favicon.ico","favicon-16.png","favicon-32.png",
    "apple-touch-icon.png","icon-192.png","icon-512.png","icon-maskable-512.png","og-card.png"];
  for (const file of assets) fs.copyFileSync(path.join(root,file),path.join(pub,file));
  // Keep staging's browser cache and installed display name distinct, and don't
  // accidentally enable the production service worker if it ever changes origin.
  const swPath = path.join(pub,"sw.js");
  fs.writeFileSync(swPath,replaceOnce(fs.readFileSync(swPath,"utf8"),/const CACHE_VERSION = "[^"]+";/g,
    'const CACHE_VERSION = "lexathon-staging-v1";',"service worker cache version"));
  const manifestPath=path.join(pub,"site.webmanifest");
  const manifest=JSON.parse(fs.readFileSync(manifestPath,"utf8"));
  manifest.name="Lexathon — Staging";manifest.short_name="Lexathon Test";
  fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+"\n");
  fs.writeFileSync(path.join(pub,"index.html"),index);
  for (const file of ["404.html","about.html","faq.html","how-to-play.html","strategy.html","privacy.html","terms.html","play/index.html"]) {
    const dst = path.join(pub,file);
    fs.mkdirSync(path.dirname(dst),{recursive:true});
    const h=sanitizeHTML(fs.readFileSync(path.join(root,file),"utf8"),origin);
    if (h.includes(PROD) || h.includes(prodKey)) throw new Error("Production config found in "+file);
    fs.writeFileSync(dst,h);
  }
  fs.writeFileSync(path.join(pub,"robots.txt"),"User-agent: *\nDisallow: /\n");
  for (const file of requiredSourceFiles) {
    fs.copyFileSync(path.join(root,"functions",file),path.join(out,"functions",file));
  }
  // The actual production game functions are copied byte-for-byte; only the
  // exported endpoint set is narrowed in this generated staging bundle.
  fs.appendFileSync(path.join(out,"functions/index.js"),
    "\n// Staging export allow-list — no digest, social, admin, scheduled or shelved-mode endpoints.\n"+
    "const STAGING_EXPORTS = new Set("+JSON.stringify(GAME_FUNCTIONS)+");\n"+
    "for (const endpoint of Object.keys(exports)) if (!STAGING_EXPORTS.has(endpoint)) delete exports[endpoint];\n");
  for (const file of ["firestore.rules","firestore.indexes.json"]) fs.copyFileSync(path.join(root,file),path.join(out,file));
  const firebase = {
    firestore:{rules:"firestore.rules",indexes:"firestore.indexes.json"},
    functions:[{source:"functions",codebase:"default",ignore:["node_modules",".git","firebase-debug.log","firebase-debug.*.log"]}],
    hosting:{public:"public",ignore:["**/.*","**/node_modules/**"],headers:[
      {source:"**",headers:[{key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"}]},
      {source:"/index.html",headers:[{key:"Cache-Control",value:"no-store"}]}
    ]},
    emulators:{auth:{host:"127.0.0.1",port:9099},firestore:{host:"127.0.0.1",port:8080},
      functions:{host:"127.0.0.1",port:5001},hosting:{host:"127.0.0.1",port:5000},ui:{enabled:true,host:"127.0.0.1",port:4000},singleProjectMode:true}
  };
  fs.writeFileSync(path.join(out,"firebase.json"),JSON.stringify(firebase,null,2)+"\n");
  fs.writeFileSync(path.join(out,".firebaserc"),JSON.stringify({projects:{default:projectId}},null,2)+"\n");
  return {projectId,origin,out,emulator};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const arg=process.argv.slice(2);
    if(!(arg.length===1 && arg[0]==="--emulator") && !(arg.length===2 && arg[0]==="--config")) {
      throw new Error("Usage: node tools/build-staging.mjs --emulator OR --config /path/to/staging-web-config.json");
    }
    const emulator=arg[0]==="--emulator";
    const raw=emulator?null:JSON.parse(fs.readFileSync(arg[1],"utf8"));
    const output=buildStaging({raw,emulator});
    console.log(JSON.stringify(output,null,2));
    console.log("Build only. No cloud resources or production files changed.");
  } catch(e) {console.error(e.message);process.exitCode=1;}
}
