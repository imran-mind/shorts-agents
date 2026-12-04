// Set up connections (#/setup): shown on the first visit while something isn't connected. Keys stay in .env.
{
const {esc,postJson,poll}=window.dash;const $=id=>document.getElementById(id);let lastKey="";
const STEPS=[
  {k:"youtubeKey",t:"YouTube key",why:"Research: finds Shorts doing far better than usual.",
   how:["Google Cloud console → APIs & Services → enable <b>YouTube Data API v3</b>.","Credentials → Create credentials → <b>API key</b>.","Add <code>YT_API_KEY=…</code> to <code>.env</code> and restart the dashboard."]},
  {k:"youtubeLogin",t:"YouTube login",why:"Uploads, comments and your channel's analytics.",
   how:["Credentials → Create credentials → <b>OAuth client ID</b>, type <b>Desktop app</b>.","Add <code>YT_CLIENT_ID</code> and <code>YT_CLIENT_SECRET</code> to <code>.env</code> and restart the dashboard.","Press <b>Sign in with Google</b>: your browser opens Google; allow access."],
   cmd:["login","Sign in with Google"]},
  {k:"telegram",t:"Telegram",why:"Each video comes to your phone to Approve, Edit, Retry or Reject. Without it, review and approve videos in Video drafts.",
   how:["In Telegram, message <b>@BotFather</b> → /newbot; copy the token.","Add <code>TELEGRAM_BOT_TOKEN=…</code> to <code>.env</code>, restart the dashboard, and send your bot any message.","Press <b>Find my chat ID</b>, then add <code>TELEGRAM_CHAT_ID=…</code> to <code>.env</code> and restart."],
   cmd:["telegram-id","Find my chat ID"]},
  {k:"googleVoice",t:"Google voice (optional)",why:"The Indian English and Hindi voices. Without it, videos use the free Kokoro voice.",
   how:["Google Cloud console → enable <b>Cloud Text-to-Speech API</b> → create an API key.","Add <code>GOOGLE_TTS_API_KEY=…</code> to <code>.env</code> and restart the dashboard."]},
];

function render(S){const C=S.connections;const key=JSON.stringify([C,!!S.job]);if(key===lastKey)return;lastKey=key;
  const done=STEPS.filter(s=>C[s.k]).length;
  $("setup").innerHTML=`<p class="small" id="setup-count">${done} of ${STEPS.length} connected.</p>
<ol class="steps">${STEPS.map((s,i)=>`<li class="${C[s.k]?"on":"off"}" data-step="${s.k}">
<header><span class="num" aria-hidden="true">${C[s.k]?"✓":i+1}</span><h3>${esc(s.t)}</h3><span class="state">${C[s.k]?"Connected":"Not connected"}</span></header>
<p class="small">${esc(s.why)}</p>
${C[s.k]?"":`<ol class="how">${s.how.map(h=>`<li>${h}</li>`).join("")}</ol>${s.cmd?`<button type="button" class="main" data-cmd="${s.cmd[0]}"${S.job?" disabled":""}>${esc(s.cmd[1])}</button><pre class="cmdout" id="out-${s.cmd[0]}" hidden></pre>`:""}`}
</li>`).join("")}</ol>
<div class="bar"><button type="button" id="setup-check">Check again</button><button type="button" class="main" id="setup-done">${done===STEPS.length?"Done":"Skip for now"}</button></div>
<p class="small">Keys live only in <code>.env</code> on this computer; the dashboard shows them read-only on Profile &amp; settings.</p>`;
  for(const b of $("setup").querySelectorAll("[data-cmd]"))b.onclick=()=>runCmd(b.dataset.cmd);
  $("setup-check").onclick=()=>{lastKey="";poll()};
  $("setup-done").onclick=()=>{localStorage.setItem("setupDone","1");window.dash.go("profile")}}

/** Runs login / telegram-id and shows its output under the step until it ends. */
async function runCmd(c){const out=$("out-"+c);out.hidden=false;out.textContent="Starting…";
  try{await postJson("/api/cmd?c="+c)}catch(e){out.textContent=e.message;return}
  let since=0,source="";
  for(let i=0;i<300;i++){await new Promise(r=>setTimeout(r,1000));
    const b=await (await fetch(`/api/log?since=${since}&source=${encodeURIComponent(source)}`)).json();
    if(b.reset||b.source!==source)out.textContent="";
    out.textContent+=b.text;since=b.next;source=b.source;
    if(!b.live)break}
  lastKey="";poll()}

window.dash.on(render);
}
