// Analytics page: KPIs, views per Short, what's working, every Short, needs you.
{
const {esc}=window.dash;const $=id=>document.getElementById(id);
const fmt=n=>n==null?"—":Math.round(n).toLocaleString("en-US");
function kpis(K){const c=K.checked;
$("kpis").innerHTML=
`<div class="kpi lead"><span>Your normal</span><b>${K.normal.views==null?"—":fmt(K.normal.views)+" views"}</b><small>${esc(K.normal.views==null?"no history yet":"median: "+K.normal.basis)}</small></div>`+
`<div class="kpi"><span>Subscribers, last 28 days</span><b>${K.subscribers28==null?"—":(K.subscribers28>=0?"+":"")+fmt(K.subscribers28)}</b><small>${K.subscribers28==null?"needs the YouTube login and a snapshot":"gained on videos posted in the last 28 days"}</small></div>`+
`<div class="kpi"><span>${c.n?"Last "+c.n+" checked at day 3":"Checked at day 3"}</span><b>${c.n?c.hits+" hit"+(c.hits===1?"":"s")+" · "+c.flops+" flop"+(c.flops===1?"":"s"):"none yet"}</b><small>${c.n?c.normal+" normal":"results come 3 days after posting"}</small></div>`+
`<div class="kpi"><span>Next upload</span><b>${esc(K.next?K.next.label:"—")}</b><small>${esc(K.next?K.next.note:"nothing waiting")}</small></div>`}
// ---- Channel section ----
let CH=null;
function drawBars(){const bars=$("bars");const V=CH?CH.rows.slice(-24):[];const W=bars.clientWidth,H=bars.clientHeight;if(!W||!H)return;
if(!V.length){bars.innerHTML=`<text x="${W/2}" y="${H/2}" text-anchor="middle" class="t-soft" font-size="14">No Shorts measured yet: run \`seed\` or wait for the first snapshot</text>`;return}
const narrow=W<520,NORMAL=CH.normal||0;
const L=narrow?34:46,R=narrow?8:70,T=18,B=28,pw=W-L-R,ph=H-T-B;
const top=Math.max(1,...V.map(v=>v.views||0),NORMAL*3.3);const nice=Math.pow(10,Math.floor(Math.log10(top)));const maxY=Math.ceil(top/nice)*nice;
const y=v=>T+ph-(v/maxY)*ph,bw=pw/V.length,gap=Math.max(3,bw*.28);
const k=n=>n>=1e6?(n/1e6)+"M":n>=1e3?(n/1e3)+"k":String(n);
let s="";for(let i=0;i<=4;i++){const t=maxY*i/4;s+=`<line x1="${L}" x2="${L+pw}" y1="${y(t)}" y2="${y(t)}" class="g-line"/><text x="${L-6}" y="${y(t)+4}" text-anchor="end" font-size="11" class="t-soft">${k(Math.round(t))}</text>`}
V.forEach((v,i)=>{const x=L+i*bw+gap/2,w=Math.max(2,bw-gap);const lab=v.episode||"";
if(v.views!=null){const cls=v.result==="hit"?"b-hit":v.result==="flop"?"b-flop":v.result==="before"?"b-before":v.result==="normal"||v.result==="unknown"?"b-norm":"b-pend";
s+=`<rect x="${x}" y="${y(v.views)}" width="${w}" height="${T+ph-y(v.views)}" rx="3" class="${cls}"><title>${esc((v.episode?v.episode+" · ":"")+v.title+" · "+fmt(v.views)+" views")}</title></rect>`;
if(v.result==="hit"&&v.multiple!=null&&!narrow)s+=`<text x="${x+w/2}" y="${y(v.views)-6}" text-anchor="middle" font-size="12" font-weight="600" class="t-ink">${esc(v.multiple)}×</text>`}
else s+=`<text x="${x+w/2}" y="${T+ph-8}" text-anchor="middle" font-size="11" class="t-soft">${narrow?"…":"soon"}</text>`;
if(lab&&(!narrow||i%2===0))s+=`<text x="${x+w/2}" y="${H-8}" text-anchor="middle" font-size="11" class="t-soft">${esc(lab)}</text>`});
if(NORMAL){s+=`<line x1="${L}" x2="${L+pw}" y1="${y(NORMAL)}" y2="${y(NORMAL)}" class="l-norm"/><line x1="${L}" x2="${L+pw}" y1="${y(NORMAL*3)}" y2="${y(NORMAL*3)}" class="l-hit"/>`;
if(!narrow)s+=`<text x="${L+pw+6}" y="${y(NORMAL)+4}" font-size="12" class="t-ink">normal</text><text x="${L+pw+6}" y="${y(NORMAL*3)+4}" font-size="12" class="t-soft">3× hit</text>`}
bars.innerHTML=s}
new ResizeObserver(drawBars).observe($("bars"));
const RES={hit:"Hit → remake",flop:"Flop → lesson",normal:"Normal",unknown:"No history yet",pending:"Waiting for day 3",scheduled:"Scheduled",pack:"Upload pack",before:"Before Shorts Agent"};
function channel(S){CH=S.channel;const n=CH.normal;
$("ch-lede").textContent=n?`Views per Short against your normal of ${fmt(n)} (dashed line) and the 3× hit line.${CH.measured?" Channel stats measured "+CH.measured+".":""}`:"No views measured yet.";
const MAXX=3.5;const wrows=g=>g.length?g.map(r=>`<div class="wrow"><span>${esc(r.k)}</span><div class="tr"><i class="${r.avg>=S.rules.hit?"hi":""}" style="width:${Math.min(r.avg/MAXX,1)*100}%"></i><span class="one" style="left:${100/MAXX}%"></span></div><em>${r.avg.toFixed(1)}× · ${r.n}</em></div>`).join(""):'<p class="small">No day-3 results yet.</p>';
$("work").innerHTML=`<p class="wh">By hook type</p>${wrows(CH.byHook)}<p class="wh">By style</p>${wrows(CH.byStyle)}<p class="small" style="margin-top:12px">Dashed line = your normal (1×). Last number = how many videos.</p>`;
const day=d=>d?new Date(d).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"}):"—";
$("rows").innerHTML=CH.rows.slice().reverse().map(v=>{const cls=v.result==="hit"?"hit":v.result==="flop"?"flop":["normal","unknown"].includes(v.result)?"":"pend";
const title=v.youtubeId?`<a href="https://www.youtube.com/shorts/${encodeURIComponent(v.youtubeId)}" target="_blank" rel="noopener noreferrer">${esc(v.title)}</a>`:esc(v.title);
return `<tr><td><b>${title}</b><br><span class="small">${esc(v.episode||"earlier Short")}</span></td><td style="white-space:nowrap">${esc(day(v.postAt))}</td><td style="white-space:nowrap">${esc(v.hookType||"—")}</td><td style="white-space:nowrap">${esc(v.style||"—")}</td><td class="num">${fmt(v.views)}</td><td class="num">${v.multiple==null?"—":Number(v.multiple).toFixed(1)+"×"}</td><td><span class="res ${cls}">${esc(RES[v.result]||v.result)}</span></td></tr>`}).join("")||'<tr><td colspan="7" class="small">No Shorts yet.</td></tr>';
$("needs").innerHTML=S.needs.length?S.needs.map(t=>{const m=/^(e\d+) v\d+ is waiting/.exec(t);return `<li>${esc(t)}${m?` · <a href="#/drafts?ep=${m[1]}">Review in Video drafts</a>`:""}</li>`}).join(""):"<li>Nothing: all caught up.</li>";
drawBars()}
window.dash.on(S=>{kpis(S.kpis);channel(S)});
window.dash.onPage("analytics",()=>drawBars());
}
