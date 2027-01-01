// Offline browser check: real markup, stylesheet and isolated practice code.
// All script tags are stripped; no Firebase or production request can occur.
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
const html = fs.readFileSync(new URL("../index.html",import.meta.url),"utf8").replace(/\r\n/g,"\n");
const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"");
const practice = html.slice(html.indexOf("        // Practice is a local simulation."),html.indexOf("        function updateCurrentRowDisplay()"));
const modeMeta = html.slice(html.indexOf("        const ARCADE_MODE_ICONS"),html.indexOf("        function renderModeLockup"));
const modeRender = html.slice(html.indexOf("        function renderMenuModes(here)"),html.indexOf("        // Picking a mode closes"));
const launch = process.env.CHROMIUM_PATH ? { executablePath:process.env.CHROMIUM_PATH, args:["--no-sandbox"] } : {};
const browser=await chromium.launch(launch);
try {
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:844}});
    await page.route("**/*",route=>route.abort());
    await page.setContent(markup);
    await page.evaluate(()=>document.documentElement.classList.add("dark"));
    await page.addScriptTag({content:`
      const MODES={sprint:{label:"SPRINT",color:"var(--c-sprint)"},marathon:{label:"MARATHON",color:"var(--c-marathon)"},endless:{label:"STAKES",color:"var(--c-endless)"},clash:{label:"CLASH",color:"var(--c-clash)"}};
      const VISIBLE_MODES=Object.keys(MODES), userProfileData={bestRunScore:4250,mmr:1450};
      const marathonAttempt={week:"test",wordIndex:8,wordCount:20};
      const marathonKeyFor=()=>"test", sprintPlayedToday=()=>false, getRankDetails=()=>({name:"Gold"}), escapeHtml=s=>String(s);
      ${modeMeta}
      ${modeRender}
      renderMenuModes("sprint");
      document.querySelector("#main-menu-modal").style.display="flex";
      `});
    const cards=page.locator("#menu-modes .menu-mode-card");
    assert.equal(await cards.count(),4);
    assert.equal(await cards.nth(2).locator(".arcade-mode-meta strong").textContent(),"4,250 pts");
    assert.equal(await cards.nth(3).locator(".arcade-mode-meta strong").textContent(),"1,450");
    assert.ok(await cards.evaluateAll(xs=>xs.every(x=>x.scrollWidth<=x.clientWidth+1)));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.evaluate(()=>{
      document.querySelector("#main-menu-modal").style.display="none";
      document.querySelector("#versus-lobby-modal").style.display="flex";
    });
    assert.equal(await page.getByText("Invite a Friend",{exact:true}).count(),1);
    await page.addScriptTag({content:`
      window.targetWords=["APPLE"]; const validWordSet=new Set(["APPLE","CRANE"]), scorePoints=[500,250,150,50,10];
      let currentMatchId=null,isVersusMode=true; window.lobbyReads=0;
      const stopLobbyCount=()=>{},listenToLobbyCount=()=>window.lobbyReads++;
      ${practice}
    `});
    await page.getByRole("button",{name:"Play Computer"}).click();
    assert.equal(await page.locator("#practice-board .tile").count(),25);
    await page.keyboard.type("APPLE");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#practice-you").textContent(),"500");
    await page.waitForTimeout(1050);
    assert.ok((await page.locator("#practice-status").textContent()).includes("Word 2"));
    await page.getByRole("button",{name:"Skip (2)"}).click();
    await page.waitForTimeout(1050);
    assert.ok((await page.locator("#practice-status").textContent()).includes("Word 3"));
    await page.getByRole("button",{name:"Back to lobby"}).click();
    assert.equal(await page.locator("#clash-practice-modal").isVisible(),false);
    assert.equal(await page.locator("#versus-lobby-modal").isVisible(),true);
    assert.equal(await page.evaluate(()=>window.lobbyReads),1);
    await page.evaluate(()=>{
      document.querySelector("#versus-lobby-modal").style.display="none";
      document.querySelector("#leaderboard-modal").style.display="flex";
      document.querySelector("#leaderboard-list").innerHTML=[1,2,3,4].map(i=>'<div class="lb-entry '+(i<4?'is-podium place-'+i:'')+'"><div class="lb-rank">#'+i+'</div><div class="lb-name-col">Player '+i+'</div><div class="lb-score">1,500</div></div>').join("");
    });
    const fills=await page.locator("#leaderboard-list .lb-entry").evaluateAll(xs=>xs.map(x=>getComputedStyle(x).backgroundColor));
    assert.equal(new Set(fills).size,4);
    const rowHeights=await page.locator("#leaderboard-list .lb-entry").evaluateAll(xs=>xs.map(x=>x.getBoundingClientRect().height));
    assert.equal(new Set(rowHeights).size,1);
    console.log("PASS competitive arcade at "+width+"px");
    await page.close();
  }
} finally {await browser.close();}
