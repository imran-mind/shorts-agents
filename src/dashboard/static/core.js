// Dashboard core: polls /api/state, shares helpers with the page scripts, and routes between pages (#/profile …).
{
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const $=id=>document.getElementById(id);
let S=null,picked="",lastJson="",current="";
const subs=[],pageSubs={};

const say=(msg,bad)=>{const j=$("job");if(j)j.innerHTML=bad?`<span class="err">${esc(msg)}</span>`:esc(msg)};
async function send(url,body){const r=await fetch(url,{method:"POST",headers:{"x-shorts-dashboard":"1","content-type":"application/json"},body:JSON.stringify(body||{})});let b={};try{b=await r.json()}catch(e){}if(!r.ok)throw new Error(b.error||("HTTP "+r.status));return b}
const postJson=url=>send(url,{});
const postBody=(url,body)=>send(url,body);

// ---- Pages ----
const PAGES=[["profile","Profile & settings"],["create","Create videos"],["runs","Video generation"],["analytics","Analytics"],["comments","Comments"],["setup","Set up connections"]];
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
async function poll(){try{const r=await fetch("/api/state"+(picked?"?date="+encodeURIComponent(picked):""));const text=await r.text();if(text===lastJson)return;lastJson=text;S=JSON.parse(text);firstVisit();render()}catch(e){say("Dashboard server not reachable: is `dashboard` still running?",true)}}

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
addEventListener("hashchange",route);
addEventListener("DOMContentLoaded",()=>{route();poll();setInterval(poll,2000)});
}
