import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStaging } from "../tools/build-staging.mjs";
const source = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fixture = {projectId:"lexathon-staging-fixture",authDomain:"lexathon-staging-fixture.firebaseapp.com",
  apiKey:"AIzaNotARealKeyForStagingFixture",appId:"1:1234567890:web:abcdef",messagingSenderId:"1234567890"};
const prod = "wordcade-387e8";
const indexSrc=fs.readFileSync(path.join(source,"index.html"),"utf8");
const prodKey=indexSrc.match(/apiKey:\s*"([^"]+)"/)[1];
const root=fs.mkdtempSync(path.join(os.tmpdir(),"lexathon-staging-"));
for(const entry of fs.readdirSync(source)) {
  if(entry === "functions" || entry === "play" || /\.(html|js|json|rules|png|ico|webmanifest)$/.test(entry)) {
    if(entry==="functions") {
      fs.mkdirSync(path.join(root,"functions"));
      for(const name of fs.readdirSync(path.join(source,"functions")).filter(f=>/\.(js|json)$/.test(f))) {
        fs.copyFileSync(path.join(source,"functions",name),path.join(root,"functions",name));
      }
    } else fs.cpSync(path.join(source,entry),path.join(root,entry),{recursive:true});
  }
}
test("rejects production/mismatched configuration and does not create a build",()=>{
  assert.throws(()=>buildStaging({root,raw:{...fixture,projectId:prod}}),/never the production/);
  assert.throws(()=>buildStaging({root,raw:{...fixture,authDomain:prod+".firebaseapp.com"}}),/SDK config/);
  assert.throws(()=>buildStaging({root,raw:{...fixture,apiKey:prodKey}}),/production API key/);
  assert.equal(fs.existsSync(path.join(root,".firebase")),false);
});
test("hosted bundle is isolated and contains real game logic, not a mock",()=>{
  const b=buildStaging({root,raw:{...fixture,measurementId:"production-analytics",private_key:"NeverCopy"}});
  const html=fs.readFileSync(path.join(b.out,"public/index.html"),"utf8");
  assert.ok(html.includes(fixture.projectId));assert.ok(html.includes("STAGING ONLY"));
  assert.ok(html.includes("const SHARE_URL_SITE = window.location.origin;"));
  assert.ok(html.includes("const callGuessSprintWord = httpsCallable"));
  for(const forbidden of [prod,prodKey,"https://lexathon.gg","production-analytics","NeverCopy","src=\"/consent.js\""]) assert.ok(!html.includes(forbidden),forbidden);
  assert.ok(!fs.existsSync(path.join(b.out,"public/admin.html")));
  assert.ok(!fs.existsSync(path.join(b.out,"public/functions")));
  assert.equal(fs.readFileSync(path.join(b.out,"firestore.rules"),"utf8"),fs.readFileSync(path.join(root,"firestore.rules"),"utf8"));
  const fn=fs.readFileSync(path.join(b.out,"functions/index.js"),"utf8");
  assert.ok(fn.startsWith(fs.readFileSync(path.join(root,"functions/index.js"),"utf8")));
  const list=JSON.parse(fn.match(/const STAGING_EXPORTS = new Set\((\[.*\])\);/)[1]);
  assert.ok(list.includes("guessSprintWord")&&list.includes("guessMarathonWord")&&list.includes("finishClashMatch"));
  assert.ok(!list.some(x=>/admin|post|Digest|generate|Ffa/i.test(x)));
  const config=JSON.parse(fs.readFileSync(path.join(b.out,"firebase.json"),"utf8"));
  assert.equal(config.hosting.public,"public");
  assert.equal(JSON.parse(fs.readFileSync(path.join(b.out,".firebaserc"),"utf8")).projects.default,fixture.projectId);
});
test("demo build connects explicitly to all three localhost emulators",()=>{
  const b=buildStaging({root,emulator:true});
  const html=fs.readFileSync(path.join(b.out,"public/index.html"),"utf8");
  assert.equal(b.projectId,"demo-lexathon-staging");
  for(const s of ['connectAuthEmulator(auth, "http://127.0.0.1:9099")','connectFirestoreEmulator(db, "127.0.0.1", 8080)','connectFunctionsEmulator(cloudFunctions, "127.0.0.1", 5001)']) assert.ok(html.includes(s),s);
  assert.ok(!html.includes(prod));
  assert.equal(fs.readFileSync(path.join(root,"index.html"),"utf8"),indexSrc);
});
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
