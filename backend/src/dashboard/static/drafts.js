// Video drafts page: a month calendar of finished videos; pick a day to see its videos, play them and decide.
{
const {esc,postJson,postBody}=window.dash;const $=id=>document.getElementById(id);
let data=null,month="",sel="",lastKey="",focusDay="",note=["",""];
const media=p=>"/media?p="+encodeURIComponent(p);
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today=()=>ymd(new Date());
const asDate=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d||1)};
const dayLabel=s=>asDate(s).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
const STATUS={ready:"Being prepared",waiting:"Waiting for you","edit-asked":"Edit asked",editing:"Being edited",retrying:"Being remade",approved:"Approved",rejected:"Rejected",private:"Private on YouTube",scheduled:"Scheduled",["on-youtube"]:"On YouTube"};
const money=n=>"$"+(n<0.01&&n>0?"<0.01":n.toFixed(2));
function took(ms,est){if(ms==null)return "—";const m=Math.round(ms/60000);const t=m<1?"< 1 min":m<60?m+" min":`${Math.floor(m/60)} h ${m%60} min`;return (est?"≈ ":"")+t}

/** ?date= or ?ep= in the address (from links like "Review e04 in Video drafts"). */
function wanted(){const q=new URLSearchParams((location.hash.split("?")[1])||"");return {date:q.get("date")||"",ep:q.get("ep")||""}}

async function load(m){
  try{const r=await fetch("/api/drafts"+(m?"?month="+m:""));if(!r.ok)return;data=await r.json();month=data.month}
  catch(e){return}
  if(!sel||!sel.startsWith(month)){
    const w=wanted();const fromEp=w.ep&&data.items.find(d=>d.episode===w.ep);
    const days=Object.keys(data.days).sort();
    sel=fromEp?fromEp.date:w.date&&w.date.startsWith(month)?w.date:data.days[today()]?today():days.at(-1)||(today().startsWith(month)?today():month+"-01");
  }
  draw();
}

function draw(force){
  if(!data)return;
  const key=JSON.stringify([data,sel,note]);
  if(!force&&key===lastKey)return;
  // Don't cut off a video that is playing; redraw once it stops.
  const v=document.querySelector("#drafts video");if(!force&&v&&!v.paused)return;
  lastKey=key;
  window.dash.crumb("drafts",dayLabel(sel));
  const first=asDate(month+"-01"),n=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const lead=(first.getDay()+6)%7; // Monday first
  const t=today();
  if(!focusDay||!focusDay.startsWith(month))focusDay=sel.startsWith(month)?sel:month+"-01";
  let cells="";
  for(let i=0;i<lead;i++)cells+=`<span class="day out" aria-hidden="true"></span>`;
  for(let d=1;d<=n;d++){const day=`${month}-${pad(d)}`,c=data.days[day]||0;
    cells+=`<button type="button" class="day${c?" has":""}${day===t?" today":""}" data-day="${day}" aria-pressed="${day===sel}" tabindex="${day===focusDay?0:-1}" aria-label="${esc(dayLabel(day))}${c?`, ${c} video${c>1?"s":""}`:", no videos"}${day===t?" (today)":""}">${d}${c?`<b>${c}</b>`:""}</button>`}
  const label=first.toLocaleDateString("en-GB",{month:"long",year:"numeric"});
  const items=data.items.filter(d=>d.date===sel);
  $("drafts").innerHTML=`<section class="cal" aria-label="Calendar">
<header><button type="button" id="cal-prev" aria-label="Previous month">‹</button><h2 id="cal-month">${esc(label)}</h2><button type="button" id="cal-next" aria-label="Next month">›</button></header>
<div class="grid" role="group" aria-labelledby="cal-month">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=>`<span class="dow" aria-hidden="true">${d}</span>`).join("")}${cells}</div>
<p class="legend">A number on a day: videos made that day. Arrow keys move, Enter picks.</p></section>
<section class="dlist" aria-live="polite"><h2 id="d-day">${esc(dayLabel(sel))}</h2>
${items.length?`<div class="dcards">${items.map(card).join("")}</div>`:`<p class="dempty">No videos made on this day.</p>`}
<p class="small ${note[1]}" id="d-msg" role="status">${esc(note[0])}</p></section>`;
  $("cal-prev").onclick=()=>shift(-1);$("cal-next").onclick=()=>shift(1);
  for(const b of document.querySelectorAll("#drafts .day[data-day]")){b.onclick=()=>{sel=focusDay=b.dataset.day;note=["",""];draw(true);document.querySelector(`#drafts [data-day="${sel}"]`).focus()};b.onkeydown=keys}
  for(const b of document.querySelectorAll("#drafts [data-play]"))b.onclick=()=>play(b.dataset.play);
  for(const b of document.querySelectorAll("#drafts [data-approve]"))b.onclick=()=>approve(b.dataset.approve);
  for(const b of document.querySelectorAll("#drafts [data-reject]"))b.onclick=()=>reject(b.dataset.reject);
}

function card(d){
  const studio=d.youtubeId?`https://studio.youtube.com/video/${encodeURIComponent(d.youtubeId)}/edit`:"";
  const sched=d.postAt?` · goes public ${esc(new Date(d.postAt).toLocaleString("en-GB",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}))}`:"";
  return `<article class="dcard" data-ep="${esc(d.episode)}">
<div class="dthumb">${d.cover?`<img src="${media(d.cover)}" alt="" loading="lazy">`:""}<button type="button" class="play" data-play="${esc(d.episode)}" aria-label="Play ${esc(d.episode)}">▶</button></div>
<div class="dbody"><h3>${esc(d.title)}</h3>
<p class="meta">${esc(d.episode)} · v${d.version}${d.seconds?` · ${Math.round(d.seconds)} s`:""}</p>
<dl class="dstats"><div><dt>Cost</dt><dd>${money(d.costUsd)}</dd></div><div><dt>Made in</dt><dd${d.estimated?' title="From the run log; newer videos are timed exactly"':""}>${took(d.makeMs,d.estimated)}</dd></div></dl>
<span class="dbadge s-${esc(d.status)}">${esc(STATUS[d.status]||d.status)}${sched}</span>
<div class="dacts">${d.status==="waiting"||d.status==="edit-asked"?`<button type="button" class="main" data-approve="${esc(d.episode)}">Approve</button><button type="button" data-reject="${esc(d.episode)}">Reject</button>`:""}${studio?`<a href="${studio}" target="_blank" rel="noopener">Open in YouTube Studio</a>`:""}</div>
</div></article>`}

function play(ep){const d=data.items.find(x=>x.episode===ep);if(!d)return;
  const c=document.querySelector(`#drafts .dcard[data-ep="${ep}"]`);c.classList.add("playing");
  c.querySelector(".dthumb").outerHTML=`<video controls autoplay playsinline src="${media(d.mp4)}"${d.cover?` poster="${media(d.cover)}"`:""} aria-label="${esc(d.title)}"></video>`;
  c.querySelector("video").onended=()=>draw(true)}

async function approve(ep){
  if(!confirm(`Approve ${ep}? It goes to YouTube as a private video, and to the next free slot.`))return;
  try{const r=await postJson("/api/approve?ep="+encodeURIComponent(ep));note=[r.message,"ok"];await load(month);window.dash.poll()}
  catch(e){note=[e.message,"err"];draw(true)}}

async function reject(ep){
  const reason=prompt(`Reject ${ep}? It won't be published. Why (optional, helps next time):`,"");
  if(reason===null)return;
  try{const r=await postBody("/api/reject?ep="+encodeURIComponent(ep),{reason});note=[r.message,"ok"];await load(month);window.dash.poll()}
  catch(e){note=[e.message,"err"];draw(true)}}

function shift(by){const f=asDate(month+"-01");const m=ymd(new Date(f.getFullYear(),f.getMonth()+by,1)).slice(0,7);sel="";focusDay="";load(m)}

function keys(e){const moves={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-99,End:99};
  if(!(e.key in moves))return;e.preventDefault();
  const n=asDate(month+"-01");const last=new Date(n.getFullYear(),n.getMonth()+1,0).getDate();
  let d=Number(e.target.dataset.day.slice(8))+moves[e.key];d=Math.min(last,Math.max(1,d));
  focusDay=`${month}-${pad(d)}`;
  for(const b of document.querySelectorAll("#drafts .day[data-day]"))b.tabIndex=b.dataset.day===focusDay?0:-1;
  document.querySelector(`#drafts [data-day="${focusDay}"]`).focus()}

let timer=0;
window.dash.onPage("drafts",()=>{const w=wanted();if(w.date||w.ep){sel="";month=""}
  load(month||(w.date?w.date.slice(0,7):""));
  clearInterval(timer);timer=setInterval(()=>{if(window.dash.page==="drafts")load(month);else clearInterval(timer)},5000)});
}
