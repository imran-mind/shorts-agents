// Profile & settings page: the channel card (editable, collapsible), video settings (language, length, voices, engines) and the connections.
{
const {esc,postBody,poll}=window.dash;const $=id=>document.getElementById(id);let lastProfile="",lastVideo="",lastConn="";
const val=(v,ph)=>v?esc(v):`<span class="blank">${esc(ph)}</span>`;
const isBlank=v=>!v||/^\[.*\]$/.test(String(v).trim()); // config placeholders like "[Your channel]"
const voiceName=v=>String(v).split("-").pop(); // en-IN-Chirp3-HD-Fenrir → Fenrir
const select=(id,key,options,current)=>`<select id="${id}" data-setting="${key}">${options.map(([v,t])=>`<option value="${esc(v)}"${String(current)===String(v)?" selected":""}>${esc(t)}</option>`).join("")}</select>`;

// ---- Channel profile: a collapsible card; each section has Edit, then Save / Cancel ----
let editing="",flashSec=null; // flashSec: [section, message, class] after a save or a refusal
const DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const SECTIONS={
  channel:{title:"Channel",
    view:P=>`<dl class="facts"><div><dt>Name</dt><dd>${val(isBlank(P.name)?"":P.name,"Channel name")}</dd></div><div><dt>Handle</dt><dd>${val(isBlank(P.handle)?"":P.handle,"@handle")}</dd></div><div><dt>Niche</dt><dd>${val(isBlank(P.niche)?"":P.niche,"Your niche")}</dd></div><div><dt>Audience</dt><dd>${val(isBlank(P.audience)?"":P.audience,"Who it's for")}</dd></div><div style="grid-column:1/-1"><dt>Description</dt><dd class="pdesc">${val(isBlank(P.description)?"":P.description,"What every video does")}</dd></div></dl>`,
    form:P=>`<div class="fgrid">${field("p-channel","Name",P.name,80)}${field("p-handle","Handle",P.handle,60)}${field("p-niche","Niche",P.niche,120)}${field("p-audience","Audience",P.audience,200)}<label class="wide" for="p-description">Description<textarea id="p-description" rows="5" maxlength="2000">${esc(P.description)}</textarea></label></div>`,
    values:()=>({channel:$("p-channel").value,handle:$("p-handle").value,niche:$("p-niche").value,audience:$("p-audience").value,description:$("p-description").value})},
  posting:{title:"Posting",
    view:P=>`<dl class="facts"><div><dt>Slots</dt><dd>${esc((P.slots||[]).join(", "))}</dd></div><div><dt>Time zone</dt><dd>${esc(P.timezone)}</dd></div></dl><p class="small">One video per slot, after you approve it.</p>`,
    form:P=>`<ol class="slots" id="p-slots">${(P.slots||[]).map(slotRow).join("")}</ol><button type="button" id="p-addslot">+ Add a slot</button>${field("p-timezone","Time zone",P.timezone,60)}`,
    values:()=>({schedule:[...document.querySelectorAll("#p-slots li")].map(li=>`${li.querySelector("select").value} ${li.querySelector("input").value}`),timezone:$("p-timezone").value})},
  comments:{title:"Comments",
    view:P=>`<dl class="facts"><div><dt>Keyword</dt><dd>${P.keyword?"“"+esc(P.keyword)+"” → your guide":val("","Keyword for your guide")}</dd></div><div><dt>Guide link</dt><dd>${val(P.guideLink,"No link yet")}</dd></div><div style="grid-column:1/-1"><dt>Reply voice</dt><dd>${esc(P.replyVoice)}</dd></div></dl>`,
    form:P=>`<div class="fgrid">${field("p-keyword","Keyword",P.keyword,30)}${field("p-link","Guide link (https)",P.guideLink,300)}<label class="wide" for="p-rvoice">Reply voice<textarea id="p-rvoice" rows="2" maxlength="300">${esc(P.replyVoice)}</textarea></label></div>`,
    values:()=>({guideKeyword:$("p-keyword").value,guideLink:$("p-link").value,voice:$("p-rvoice").value})},
};
function field(id,label,v,max){return `<label for="${id}">${esc(label)}<input type="text" id="${id}" value="${esc(v??"")}" maxlength="${max}"></label>`}
function slotRow(slot){const [d,t]=String(slot||"Mon 19:00").split(" ");return `<li><select aria-label="Day">${DAYS.map(x=>`<option${x===d?" selected":""}>${x}</option>`).join("")}</select><input type="time" aria-label="Time" value="${esc(t)}"><button type="button" class="rm" aria-label="Remove this slot">×</button></li>`}

function profile(P){
  if(editing)return; // never redraw under the owner's typing
  const pkey=JSON.stringify([P.name,P.handle,P.niche,P.description,P.audience,P.slots,P.timezone,P.keyword,P.guideLink,P.replyVoice,flashSec]);if(pkey===lastProfile)return;lastProfile=pkey;
  draw(P)}
function draw(P){
  const name=isBlank(P.name)?"":P.name;
  const ini=(name||"?").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  const handle=isBlank(P.handle)?"":P.handle;
  const card=$("pv");
  card.innerHTML=`<summary><span class="av" aria-hidden="true">${esc(ini)}</span><span class="pmain"><b class="pname">${val(name,"Channel name")}</b><span class="handle">${handle?esc(handle.startsWith("@")?handle:"@"+handle):"@handle"}</span><span class="genre">${val(isBlank(P.niche)?"":P.niche,"Your niche")}</span></span><span class="chev" aria-hidden="true"></span></summary>
  ${Object.entries(SECTIONS).map(([k,sec])=>`<section class="psec${editing===k?" editing":""}" data-sec="${k}" aria-labelledby="ps-${k}">
  <header><h3 id="ps-${k}">${sec.title}</h3>${editing===k?"":`<button type="button" class="edit" data-edit="${k}" aria-label="Edit ${sec.title.toLowerCase()}">Edit</button>`}</header>
  ${editing===k?`<form data-form="${k}">${sec.form(P)}<div class="bar"><button class="main" type="submit">Save</button><button type="button" data-cancel>Cancel</button><span class="small" role="status" id="pm-${k}"></span></div></form>`:sec.view(P)}
  ${editing!==k&&flashSec&&flashSec[0]===k?`<p class="small ${flashSec[2]}" role="status">${esc(flashSec[1])}</p>`:""}
  </section>`).join("")}
  <p class="small">Every writing prompt uses these, so changes apply to the next script.</p>`;
  for(const b of card.querySelectorAll("[data-edit]"))b.onclick=()=>{editing=b.dataset.edit;flashSec=null;draw(window.dash.state.profile);const f=card.querySelector("form input,form textarea");if(f)f.focus()};
  const form=card.querySelector("form[data-form]");
  if(form){
    form.querySelector("[data-cancel]").onclick=()=>{editing="";lastProfile="";profile(window.dash.state.profile)};
    form.onsubmit=e=>{e.preventDefault();saveSection(form.dataset.form)};
    form.onkeydown=e=>{if(e.key==="Escape")form.querySelector("[data-cancel]").click()};
    const add=$("p-addslot");if(add)add.onclick=()=>{$("p-slots").insertAdjacentHTML("beforeend",slotRow("Mon 19:00"));bindSlots()};
    bindSlots();
  }
}
function bindSlots(){for(const b of document.querySelectorAll("#p-slots .rm"))b.onclick=()=>b.closest("li").remove()}
async function saveSection(k){const msg=$("pm-"+k);
  try{const r=await postBody("/api/profile",{section:k,values:SECTIONS[k].values()});editing="";flashSec=[k,r.message+".","ok"];lastProfile="";await poll();profile(window.dash.state.profile)}
  catch(e){msg.textContent="Not saved: "+e.message;msg.className="small err"}}

// ---- Video settings: a form with one Save ----
const FIELDS=[["set-lang","language"],["set-len","targetSeconds"],["set-voice","voice"],["set-hvoice","hinglishVoice"],["set-engine","engine"],["set-renderer","renderer"]];
let saved={},flash=null; // flash: the last save message, kept when the form redraws
const current=()=>Object.fromEntries(FIELDS.map(([id,k])=>[k,k==="targetSeconds"?Number($(id).value):$(id).value]));
const changes=()=>{const c=current();return Object.fromEntries(Object.entries(c).filter(([k,v])=>String(v)!==String(saved[k])))};
function dirty(){const n=Object.keys(changes()).length;if(n)flash=null;$("set-save").disabled=!n;$("set-undo").hidden=!n;
  const msg=$("set-msg");if(n){msg.textContent=`Unsaved changes (${n})`;msg.className="warn"}else if(msg.className==="warn"){msg.textContent="";msg.className=""}
  $("set-kokoro").hidden=$("set-engine").value!=="kokoro"}

function videoSettings(P){
  const vkey=JSON.stringify([P.language,P.targetSeconds,P.voice,P.hinglishVoice,P.engine,P.renderer,P.format]);
  if(vkey===lastVideo)return;
  if($("set-save")&&Object.keys(changes()).length)return; // don't throw away the owner's unsaved choices
  lastVideo=vkey;
  saved={language:P.language,targetSeconds:P.targetSeconds,voice:P.voice,hinglishVoice:P.hinglishVoice,engine:P.engine,renderer:P.renderer};
  const V=P.voices||{english:[],hinglish:[]};
  $("vset").innerHTML=`<h3>Video settings</h3><p class="small">Apply to the next new video. Videos already made keep theirs.</p>
<form id="set-form"><dl class="facts">
<div><dt><label for="set-lang">Video language</label></dt><dd>${select("set-lang","language",[["english","English"],["hinglish","Hinglish (Roman script)"]],P.language)}</dd></div>
<div><dt><label for="set-len">Video length</label></dt><dd>${select("set-len","targetSeconds",(P.lengths||[]).map(n=>[n,n+" seconds"]),P.targetSeconds)}</dd></div>
<div><dt><label for="set-engine">Voice engine</label></dt><dd>${select("set-engine","engine",(P.engines||[]).map(e=>[e.id,e.label]),P.engine)}</dd></div>
<div><dt><label for="set-renderer">Video engine</label></dt><dd>${select("set-renderer","renderer",(P.renderers||[]).map(e=>[e.id,e.label]),P.renderer)}</dd></div>
<div><dt><label for="set-voice">English voice</label></dt><dd>${select("set-voice","voice",V.english.map(v=>[v,voiceName(v)+" · Indian English male"]),P.voice)}</dd></div>
<div><dt><label for="set-hvoice">Hinglish voice</label></dt><dd>${select("set-hvoice","hinglishVoice",V.hinglish.map(v=>[v,voiceName(v)+" · Hindi male"]),P.hinglishVoice)}</dd></div>
<div style="grid-column:1/-1"><dt>Format</dt><dd id="p-format">${esc(P.format)}</dd></div>
</dl>
<p class="small" id="set-kokoro" hidden>Kokoro speaks with its own local voice; the English and Hinglish voices above are Google's.</p>
<div class="bar" style="margin-top:12px"><button class="main" type="submit" id="set-save" disabled>Save</button><button type="button" id="set-undo" hidden>Discard changes</button><span class="small" id="set-msg" role="status"></span></div>
</form>`;
  for(const [id] of FIELDS)$(id).onchange=dirty;
  $("set-undo").onclick=()=>{for(const [id,k] of FIELDS)$(id).value=String(saved[k]);dirty()};
  $("set-form").onsubmit=e=>{e.preventDefault();save()};
  dirty();
  if(flash){$("set-msg").textContent=flash[0];$("set-msg").className=flash[1]}
}

async function save(){const change=changes();if(!Object.keys(change).length)return;const msg=$("set-msg");$("set-save").disabled=true;
  try{const b=await postBody("/api/settings",change);saved={...saved,...change};lastVideo="";flash=[b.message+".","ok"];msg.textContent=flash[0];msg.className="ok";await poll()}
  catch(e){msg.textContent="Not saved: "+e.message;msg.className="bad";$("set-save").disabled=false}}

// ---- Connections: read-only keys from .env, masked, with Show / Hide (Show works on this computer only) ----
const CONN=[
 ["youtubeKey","YouTube key","Research: finds Shorts doing far better than usual.",["YT_API_KEY"]],
 ["youtubeLogin","YouTube login","Uploads, comments and your channel's analytics.",["YT_CLIENT_ID","YT_CLIENT_SECRET"]],
 ["telegram","Telegram","Sends each video to your phone to Approve, Edit, Retry or Reject.",["TELEGRAM_BOT_TOKEN","TELEGRAM_CHAT_ID"]],
 ["googleVoice","Google voice","The Indian English and Hindi voices (without it: Kokoro).",["GOOGLE_TTS_API_KEY"]],
];
const shown={}; // name → full value while shown
function connections(C,X){const key=JSON.stringify([C,X]);if(key===lastConn)return;lastConn=key;
const keys=Object.fromEntries(((X&&X.keys)||[]).map(k=>[k.name,k]));
const row=n=>{const k=keys[n]||{set:false,masked:""};return `<div class="key" data-key="${n}"><code class="kname">${n}</code>${k.set
  ?`<code class="kval" id="kv-${n}">${esc(shown[n]??k.masked)}</code><button type="button" class="kbtn" data-show="${n}" aria-pressed="${n in shown}" aria-label="${n in shown?"Hide":"Show"} ${n}">${n in shown?"Hide":"Show"}</button>`
  :`<span class="kval unset">not set</span>`}</div>`};
$("conns").innerHTML=`<h3>Connections</h3><p class="small">Read-only, from <code>.env</code> on this computer. Edit <code>.env</code> and restart the dashboard to change them. <a href="#/setup">How to connect each one</a></p>
<ul class="conn">${CONN.map(([k,t,what,names])=>`<li class="${C[k]?"on":"off"}" data-conn="${k}"><b>${esc(t)}</b><span class="state">${C[k]?"Connected":"Not set up"}</span><p>${esc(what)}</p>
${names.map(row).join("")}
${k==="youtubeLogin"?(X&&X.loginAt?`<p class="small">Signed in · token saved ${esc(new Date(X.loginAt).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}))}</p>`:`<p class="small">Not signed in. <a href="#/setup">Sign in with Google</a></p>`):""}
</li>`).join("")}</ul><p class="small" id="key-msg" role="status"></p>`;
for(const b of $("conns").querySelectorAll("[data-show]"))b.onclick=()=>toggleKey(b.dataset.show)}
async function toggleKey(n){const msg=$("key-msg");msg.textContent="";
  if(n in shown){delete shown[n]}
  else{try{const r=await postBody("/api/secret?name="+encodeURIComponent(n),{});shown[n]=r.value}catch(e){msg.textContent=e.message;msg.className="small err";return}}
  lastConn="";const S=window.dash.state;connections(S.connections,S.secrets)}
// Keys are hidden again when you leave the page.
addEventListener("hashchange",()=>{if(!location.hash.startsWith("#/profile")&&Object.keys(shown).length){for(const n in shown)delete shown[n];lastConn=""}});

window.dash.on(S=>{profile(S.profile);videoSettings(S.profile);connections(S.connections,S.secrets)});
}
