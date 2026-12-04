// Profile & settings page: the channel card, video settings (language, length, voices, engines) and the connections.
{
const {esc,postBody,poll}=window.dash;const $=id=>document.getElementById(id);let lastProfile="",lastVideo="",lastConn="";
const val=(v,ph)=>v?esc(v):`<span class="blank">${esc(ph)}</span>`;
const isBlank=v=>!v||/^\[.*\]$/.test(String(v).trim()); // config placeholders like "[Your channel]"
const voiceName=v=>String(v).split("-").pop(); // en-IN-Chirp3-HD-Fenrir → Fenrir
const select=(id,key,options,current)=>`<select id="${id}" data-setting="${key}">${options.map(([v,t])=>`<option value="${esc(v)}"${String(current)===String(v)?" selected":""}>${esc(t)}</option>`).join("")}</select>`;

function profile(P){const pkey=JSON.stringify([P.name,P.handle,P.niche,P.description,P.audience,P.schedule,P.keyword]);if(pkey===lastProfile)return;lastProfile=pkey;
const name=isBlank(P.name)?"":P.name;
const ini=(name||"?").trim().split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
const handle=isBlank(P.handle)?"":P.handle;
$("pv").innerHTML=`<div class="av" aria-hidden="true">${esc(ini)}</div><div class="pmain"><h2>${val(name,"Channel name")}<span class="handle">${handle?esc(handle.startsWith("@")?handle:"@"+handle):"@handle (set it in config.json)"}</span></h2><span class="genre">${val(isBlank(P.niche)?"":P.niche,"Add your niche in config.json")}</span><p class="pdesc">${val(isBlank(P.description)?"":P.description,"What every video does: set description in config.json")}</p></div>
<dl class="facts"><div><dt>Audience</dt><dd>${val(isBlank(P.audience)?"":P.audience,"Who it's for")}</dd></div><div><dt>Posting schedule</dt><dd>${esc(P.schedule)}</dd></div><div><dt>Comment keyword</dt><dd>${P.keyword?"“"+esc(P.keyword)+"” → your guide":val("","Keyword for your guide")}</dd></div></dl>
<p class="small" style="flex:1 1 100%">Name, niche, description and audience live in config.json; every writing prompt uses them.</p>`}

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

const CONN=[
 ["youtubeKey","YouTube key","Research: finds Shorts doing far better than usual.","Add YT_API_KEY to .env (Google Cloud → Credentials → API key)."],
 ["youtubeLogin","YouTube login","Uploads, comments and your channel's analytics.","Run npx tsx src/cli.ts login (needs YT_CLIENT_ID and YT_CLIENT_SECRET in .env)."],
 ["telegram","Telegram","Sends each video to your phone to Approve, Edit, Retry or Reject.","Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to .env (run telegram-id after messaging the bot)."],
 ["googleVoice","Google voice","The Indian English and Hindi voices.","Add GOOGLE_TTS_API_KEY to .env. Without it videos use the Kokoro voice."],
];
function connections(C){const key=JSON.stringify(C);if(key===lastConn)return;lastConn=key;
$("conns").innerHTML=`<h3>Connections</h3><p class="small">Read from .env and data/ on this computer. Restart the dashboard after changing .env.</p><ul class="conn">${CONN.map(([k,t,what,fix])=>`<li class="${C[k]?"on":"off"}" data-conn="${k}"><b>${esc(t)}</b><span class="state">${C[k]?"Connected":"Not set up"}</span><p>${esc(what)}</p>${C[k]?"":`<p class="fix">${esc(fix)}</p>`}</li>`).join("")}</ul>`}

window.dash.on(S=>{profile(S.profile);videoSettings(S.profile);connections(S.connections)});
}
