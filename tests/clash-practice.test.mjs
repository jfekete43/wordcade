// Execute the actual local practice closure with a deterministic clock and a
// minimal DOM; no Firebase, persistence, main game state, or network stubs.
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/\r\n/g,"\n");
const practice=html.slice(html.indexOf("        // Practice is a local simulation."),html.indexOf("        function updateCurrentRowDisplay()"));
assert.ok(practice.includes("window.openClashPractice"));
class Element {
  constructor(){this.style={};this.children=[];this.textContent="";this.disabled=false;this.classes=new Set();this.listeners={};
    this.classList={add:(...x)=>x.forEach(v=>this.classes.add(v)),remove:(...x)=>x.forEach(v=>this.classes.delete(v)),
      contains:x=>this.classes.has(x),toggle:(x,on)=>on?this.classes.add(x):this.classes.delete(x)};
  }
  append(...x){this.children.push(...x);}
  replaceChildren(...x){this.children=x;}
  setAttribute(){}
  addEventListener(name,fn){this.listeners[name]=fn;}
  blur(){}
}
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
const window={targetWords:["APPLE"]};
let keydown, now=1000, nextId=1, lobbyStops=0,lobbyStarts=0;
const intervals=new Map(),timeouts=new Map();
const document={getElementById:el,createElement:()=>new Element(),activeElement:new Element(),
  addEventListener:(name,fn)=>{if(name==="keydown")keydown=fn;}};
const fakeDate={now:()=>now}, fakeMath=Object.create(Math);fakeMath.random=()=>0;
new Function("window","document","validWordSet","scorePoints","currentMatchId","isVersusMode","stopLobbyCount","listenToLobbyCount","alert","setInterval","clearInterval","setTimeout","clearTimeout","Date","Math","HTMLInputElement","HTMLButtonElement",
  practice)(window,document,new Set(["APPLE","ALLEY","CRANE"]),[500,250,150,50,10],null,true,()=>lobbyStops++,()=>lobbyStarts++,()=>assert.fail("Unexpected alert"),
  cb=>{const id=nextId++;intervals.set(id,cb);return id;},id=>intervals.delete(id),
  cb=>{const id=nextId++;timeouts.set(id,cb);return id;},id=>timeouts.delete(id),fakeDate,fakeMath,class{},class{});
const key=k=>keydown({key:k,target:document.activeElement,preventDefault(){},stopImmediatePropagation(){}});
const type=word=>{for(const k of word)key(k);key("Enter");};
const advance=()=>{for(const [id,fn] of [...timeouts]){timeouts.delete(id);fn();}};
const tick=ms=>{now+=ms;for(const fn of [...intervals.values()])fn();};
window.openClashPractice();
assert.equal(lobbyStops,1);
assert.equal(el("clash-practice-modal").style.display,"flex");
assert.equal(el("practice-board").children.length,5);
type("ALLEY"); // duplicate L is only counted once in APPLE.
const row=el("practice-board").children[0].children;
assert.ok(row[0].classes.has("correct"));
assert.ok(row[1].classes.has("present"));
assert.ok(row[2].classes.has("absent"));
assert.ok(row[3].classes.has("present"));
assert.ok(row[4].classes.has("absent"));
type("APPLE");
assert.equal(el("practice-you").textContent,"250");
advance();
assert.match(el("practice-status").textContent,/Word 2/);
el("practice-skip").onclick();
assert.equal(el("practice-skip").textContent,"Skip (1)");
advance();
assert.match(el("practice-status").textContent,/Word 3/);
tick(18001);
assert.equal(el("practice-bot").textContent,"250");
el("practice-exit").onclick();
assert.equal(lobbyStarts,1);
assert.equal(intervals.size,0);
assert.equal(timeouts.size,0);
assert.equal(el("clash-practice-modal").style.display,"none");
window.openClashPractice();
type("APPLE"); advance(); type("APPLE");
assert.equal(el("practice-you").textContent,"1,000");
assert.equal(el("practice-status").textContent,"You won!");
assert.equal(intervals.size,0);
console.log("PASS local practice duplicate grading, points, progression, skips, simulated opponent, win and cleanup");
