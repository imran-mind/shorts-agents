// Comments page: reply drafts in your voice; nothing posts until you press Post.
{
const {esc}=window.dash;const $=id=>document.getElementById(id);
// ---- Replies ----
let tab="draft",lastReplies="";const edits={},notes={};
const TABS=[["draft","Drafts"],["posted","Posted"],["skip","Skipped"],["failed","Failed"]];
async function postBody(url,body){const r=await fetch(url,{method:"POST",headers:{"x-shorts-dashboard":"1","content-type":"application/json"},body:JSON.stringify(body||{})});let b={};try{b=await r.json()}catch(e){}if(!r.ok)throw new Error(b.error||("HTTP "+r.status));return b}
function replies(S,force){const R=S.replies||[];const key=JSON.stringify([R,tab,S.profile.keyword,S.connections.youtubeLogin]);if(!force&&key===lastReplies)return;
const busy=document.activeElement&&document.activeElement.closest&&document.activeElement.closest("#r-list textarea");if(busy&&!force)return;lastReplies=key;
const count=s=>R.filter(d=>s==="draft"?(d.status==="draft"||d.status==="approved"):d.status===s).length;
$("r-tabs").innerHTML=TABS.map(([k,t])=>`<button type="button" role="tab" aria-selected="${tab===k}" data-tab="${k}">${esc(t)} · ${count(k)}</button>`).join("");
for(const b of $("r-tabs").querySelectorAll("button"))b.onclick=()=>{tab=b.dataset.tab;replies(S,true)};
const shown=R.filter(d=>tab==="draft"?(d.status==="draft"||d.status==="approved"):d.status===tab);
$("r-list").innerHTML=shown.length?shown.map((d,i)=>{const id=esc(d.commentId);const editable=d.status==="draft"||d.status==="failed"||d.status==="approved";
const tag=d.kind==="guide"?`<span class="tag">keyword ${esc(S.profile.keyword)} → guide link</span>`:d.kind==="correction"?'<span class="tag">gentle correction</span>':"";
return `<article class="rcard" data-id="${id}"><div class="who"><span><b>${esc(d.author||"someone")}</b> <span class="small">on ${esc(d.episode||"?")}${d.at?" · "+esc(new Date(d.at).toLocaleString()):""}</span></span>${tag}</div>
<p class="c">${esc(d.comment)}</p>
${editable?`<label for="rd-${i}">Draft reply</label><textarea id="rd-${i}" data-id="${id}">${esc(edits[d.commentId]??d.draft)}</textarea>
<div class="bar" style="margin-top:10px"><button class="main" type="button" data-act="post">${d.status==="approved"?"Approved: posting…":d.status==="failed"?"Try again":"Post reply"}</button><button type="button" data-act="rewrite">Rewrite</button><button type="button" data-act="skip">Skip</button></div>`
:`<p>${d.draft?"→ "+esc(d.draft):'<span class="small">'+esc(d.why||"skipped")+"</span>"}</p>`}
${d.error?`<p class="msg err">${esc(d.error)}</p>`:""}${notes[d.commentId]?`<p class="msg" role="status">${esc(notes[d.commentId])}</p>`:""}</article>`}).join("")
:`<p class="small">${tab==="draft"?"No drafts waiting. Tick checks new comments every 30 minutes.":"Nothing here."}</p>`;
for(const t of $("r-list").querySelectorAll("textarea"))t.oninput=()=>{edits[t.dataset.id]=t.value};
for(const b of $("r-list").querySelectorAll("button[data-act]"))b.onclick=async()=>{const card=b.closest(".rcard"),id=card.dataset.id,act=b.dataset.act;
const ta=card.querySelector("textarea");
if(act==="post"&&!confirm("Post this reply publicly on YouTube?"))return;
for(const x of card.querySelectorAll("button"))x.disabled=true;notes[id]=act==="rewrite"?"Asking Claude for a new draft…":"Working…";replies(window.dash.state,true);
try{const r=await postBody(`/api/reply?id=${encodeURIComponent(id)}&action=${act}`,act==="post"?{text:ta?ta.value:""}:{});notes[id]=r.message;if(act==="rewrite"){delete edits[id]}}
catch(e){notes[id]=e.message}
lastReplies="";window.dash.poll()};
const loginNote=S.connections.youtubeLogin?"":`<p class="small" style="margin-top:12px">Posting needs the YouTube login: run <code>npx tsx src/cli.ts login</code>. Until then, approved replies wait.</p>`;
$("r-rules").innerHTML=`<h3 style="font-size:18px">Reply rules</h3><dl class="facts" style="grid-template-columns:1fr"><div><dt>Your voice</dt><dd>${esc(S.reply.voice)}</dd></div><div><dt>Keyword</dt><dd>“${esc(S.profile.keyword)}” → ${S.reply.guideLink?esc(S.reply.guideLink):'<span class="blank">no guide link set (reply.guideLink)</span>'}</dd></div><div><dt>Auto-skip</dt><dd>Spam, insults and comments that need no answer</dd></div><div><dt>Posting</dt><dd>${S.reply.autoPost?"Automatic (reply.autoPost is on)":"Only when you press Post"}</dd></div></dl>${loginNote}<p class="small" style="margin-top:12px">Change these in config.json → reply.</p>`}
window.dash.on(S=>replies(S,false));
}
