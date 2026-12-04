// Profile & settings page: the channel card, language, length and voices, and the connections.
{
const {esc}=window.dash;const $=id=>document.getElementById(id);let lastProfile="";
const fmt=n=>n==null?"—":Math.round(n).toLocaleString("en-US");
const val=(v,ph)=>v?esc(v):`<span class="blank">${esc(ph)}</span>`;
const isBlank=v=>!v||/^\[.*\]$/.test(String(v).trim()); // config placeholders like "[Your channel]"
function profile(P){const pkey=JSON.stringify(P);if(pkey===lastProfile)return;lastProfile=pkey; // re-render only on change, so an open dropdown isn't reset
const name=isBlank(P.name)?"":P.name;
const ini=(name||"?").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
const handle=isBlank(P.handle)?"":P.handle;
$("pv").innerHTML=`<div class="av" aria-hidden="true">${esc(ini)}</div><div class="pmain"><h2>${val(name,"Channel name")}<span class="handle">${handle?esc(handle.startsWith("@")?handle:"@"+handle):"@handle (set it in config.json)"}</span></h2><span class="genre">${val(isBlank(P.niche)?"":P.niche,"Add your niche in config.json")}</span><p class="pdesc">${val(isBlank(P.description)?"":P.description,"What every video does: set description in config.json")}</p></div>
<dl class="facts"><div><dt>Audience</dt><dd>${val(isBlank(P.audience)?"":P.audience,"Who it's for")}</dd></div><div><dt><label for="set-lang">Video language</label></dt><dd><select id="set-lang" data-setting="language">${[["english","English"],["hinglish","Hinglish"]].map(([v,t])=>`<option value="${v}"${P.language===v?" selected":""}>${t}</option>`).join("")}</select></dd></div><div><dt><label for="set-len">Video length</label></dt><dd><select id="set-len" data-setting="targetSeconds">${(P.lengths||[]).map(n=>`<option value="${n}"${P.targetSeconds===n?" selected":""}>${n} seconds</option>`).join("")}</select></dd></div><div><dt>Format</dt><dd id="p-format">${esc(P.format)}</dd></div><div><dt>Posting schedule</dt><dd>${esc(P.schedule)}</dd></div><div><dt>Comment keyword</dt><dd>${P.keyword?"“"+esc(P.keyword)+"” → your guide":val("","Keyword for your guide")}</dd></div></dl>
<p class="small" style="flex:1 1 100%"><span id="set-msg" role="status"></span> Language and length are set here and apply to the next new video; the rest is in config.json. Every writing prompt uses them.</p>`;
for(const sel of $("pv").querySelectorAll("select[data-setting]"))sel.onchange=()=>saveSetting(sel)}
async function saveSetting(sel){const k=sel.dataset.setting,v=k==="targetSeconds"?Number(sel.value):sel.value;const msg=$("set-msg");
try{const r=await fetch("/api/settings",{method:"POST",headers:{"x-shorts-dashboard":"1","content-type":"application/json"},body:JSON.stringify({[k]:v})});const b=await r.json().catch(()=>({}));
if(!r.ok)throw new Error(b.error||("HTTP "+r.status));msg.textContent=b.message+".";msg.className="ok";window.dash.poll()}
catch(e){msg.textContent="Not saved: "+e.message;msg.className="bad";lastProfile="";window.dash.poll()}}
window.dash.on(S=>profile(S.profile));
}
