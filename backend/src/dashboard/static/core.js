// Dashboard core: polls /api/state, shares helpers with the page scripts, and routes between pages (#/profile …).
{
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const $=id=>document.getElementById(id);
let S=null,picked="",lastJson="",current="";
const subs=[],pageSubs={};

const say=(msg,bad)=>{const j=$("job");if(j)j.innerHTML=bad?`<span class="err">${esc(msg)}</span>`:esc(msg)};
// ---- Loaders: every POST shows a progress bar; the button that started it spins with a working label ----
let lastBtn=null,lastAt=0,inflight=0;
addEventListener("click",e=>{const b=e.target instanceof Element&&e.target.closest("button");if(b){lastBtn=b;lastAt=Date.now()}},true);
addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target instanceof HTMLInputElement){const row=e.target.closest("li,form,.dayrow,.psec");const b=row&&row.querySelector("button.main,button[data-act='add'],button[type=submit]");if(b){lastBtn=b;lastAt=Date.now()}}},true);
const WORK={save:"Saving…",add:"Adding…",approve:"Approving…",reject:"Rejecting…",delete:"Deleting…",post:"Posting…",skip:"Skipping…",rewrite:"Rewriting…",show:"Loading…",generate:"Starting…",plan:"Starting…",run:"Starting…",tick:"Starting…",sign:"Opening…",find:"Checking…",let:"Starting…",upload:"Uploading…"};
function workLabel(b){const t=(b.textContent||"").trim();if(!t||t.length<2)return "";const w=t.split(/\s+/)[0].toLowerCase();return WORK[w]||"Working…"}
function busyOn(b){if(!b||b.getAttribute("aria-busy")==="true")return null;
  const html=b.innerHTML,dis=b.disabled,label=workLabel(b);
  b.style.minWidth=b.offsetWidth+"px";b.setAttribute("aria-busy","true");b.disabled=true;
  b.innerHTML=`<span class="spin" aria-hidden="true"></span>${label?`<span>${esc(label)}</span>`:""}`;
  return()=>{if(!b.isConnected)return;b.innerHTML=html;b.disabled=dis;b.removeAttribute("aria-busy");b.style.minWidth=""}}
function progress(d){inflight=Math.max(0,inflight+d);const p=$("progress");if(p)p.hidden=inflight===0;document.body.toggleAttribute("data-busy",inflight>0)}
async function send(url,body){
  const btn=lastBtn&&Date.now()-lastAt<1500&&lastBtn.isConnected?lastBtn:null;lastBtn=null;
  const undo=busyOn(btn);progress(1);const t0=Date.now();
  try{const r=await fetch(url,{method:"POST",headers:{"x-shorts-dashboard":"1","content-type":"application/json"},body:JSON.stringify(body||{})});let b={};try{b=await r.json()}catch(e){}if(!r.ok)throw new Error(b.error||("HTTP "+r.status));return b}
  finally{const wait=300-(Date.now()-t0);if(wait>0)await new Promise(r=>setTimeout(r,wait));progress(-1);if(undo)undo();lastJson=""}}
const postJson=url=>send(url,{});
const postBody=(url,body)=>send(url,body);

// ---- Pages ----
const PAGES=[["profile","Profile & settings"],["create","Create videos"],["runs","Video generation"],["drafts","Video drafts"],["analytics","Analytics"],["comments","Comments"],["setup","Set up connections"]];
const TITLE=Object.fromEntries(PAGES);
function route(){
  const m=/^#\/(\w+)/.exec(location.hash);
  const id=m&&TITLE[m[1]]?m[1]:"runs";
  for(const p of document.querySelectorAll(".page"))p.hidden=p.dataset.page!==id;
  for(const a of document.querySelectorAll(".nav a"))if(a.dataset.page===id)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
  document.title=TITLE[id]+" · Shorts Agent";
  if(id!==current){current=id;scrollTo(0,0)}
  crumbs();
  for(const f of pageSubs[id]||[])f();
}
const crumbTail={};
function crumbs(){const id=current;$("crumbs").innerHTML=`<a href="#/runs">Shorts Agent</a><span class="sep" aria-hidden="true">›</span><b>${esc(TITLE[id])}</b>${crumbTail[id]?`<span class="sep" aria-hidden="true">›</span><span>${esc(crumbTail[id])}</span>`:""}`}

// ---- State ----
function render(){
  const busy=!!(S.job||(S.autorun&&S.autorun.running));
  const dot=document.querySelector('.nav a[data-page="runs"] .live');if(dot)dot.hidden=!busy;
  for(const f of subs){try{f(S)}catch(e){console.error(e)}}
}
let firstState=true;
/** First visit with something not connected: open the setup page (unless a page was asked for, or it was skipped). */
function firstVisit(){if(!firstState)return;firstState=false;
  const c=S.connections;const missing=Object.values(c).some(v=>!v);
  if(missing&&!localStorage.getItem("setupDone")&&(!location.hash||location.hash==="#/"||location.hash==="#/runs"))location.hash="#/setup"}
/** Background refresh pauses while a save is in flight, so a half-saved state never redraws a form; a save forces the next refresh. */
async function poll(background){if(background===true&&inflight)return;try{const r=await fetch("/api/state"+(picked?"?date="+encodeURIComponent(picked):""));const text=await r.text();if(text===lastJson)return;lastJson=text;S=JSON.parse(text);firstVisit();render()}catch(e){say("Dashboard server not reachable: is `dashboard` still running?",true)}}

window.dash={esc,postJson,postBody,poll,say,
  get state(){return S},
  get page(){return current},
  /** Called with the state after every change (and now, if there is one). */
  on(f){subs.push(f);if(S)f(S)},
  /** Called when the page becomes visible. */
  onPage(id,f){(pageSubs[id]??=[]).push(f)},
  /** Shows another run in the graph. */
  pick(d){picked=d;lastJson="";poll()},
  /** Extra breadcrumb text for a page (e.g. the chosen date). */
  crumb(id,text){crumbTail[id]=text;if(current===id)crumbs()},
  go(id){location.hash="#/"+id}};
// ---- Sidebar: hide to an icon rail and back; remembered on this browser ----
function sidebar(collapsed){const app=document.querySelector(".app"),t=$("sidetoggle");if(!app||!t)return;
  app.classList.toggle("collapsed",collapsed);const label=collapsed?"Show menu":"Hide menu";
  t.setAttribute("aria-expanded",String(!collapsed));t.setAttribute("aria-label",label);t.title=label;
  for(const a of document.querySelectorAll(".nav a")){const name=a.querySelector("span").textContent;if(collapsed){a.setAttribute("aria-label",name);a.title=name}else{a.removeAttribute("aria-label");a.removeAttribute("title")}}}
addEventListener("DOMContentLoaded",()=>{sidebar(localStorage.getItem("sidebar")==="collapsed");
  $("sidetoggle").onclick=()=>{const c=!document.querySelector(".app").classList.contains("collapsed");localStorage.setItem("sidebar",c?"collapsed":"open");sidebar(c)}});
addEventListener("hashchange",route);
addEventListener("DOMContentLoaded",()=>{route();poll();setInterval(()=>poll(true),2000)});
}
