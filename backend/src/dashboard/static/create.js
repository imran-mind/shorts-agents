// Create videos page: ideas by date (this file), run mode and "make a video now" (added by later stories).
{
const {esc,postBody,poll}=window.dash;const $=id=>document.getElementById(id);
let day="",editing="",adding=false,lastKey="",lastCrumb="";const notes={};

const addDays=(d,n)=>{const x=new Date(d+"T00:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const label=(d,today)=>d===today?"Today":d===addDays(today,1)?"Tomorrow":new Date(d+"T00:00:00Z").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
const STATUS={queued:"Waiting",making:"Making now",made:"Made",failed:"Failed"};

$("create").innerHTML=`
<section class="panel" id="ideas" aria-labelledby="ideas-h">
<div class="phead"><div><h2 id="ideas-h" style="font-size:22px">Video ideas by date</h2><p class="small" id="ideas-rule"></p></div>
<label class="small" style="display:flex;align-items:center;gap:8px">Any date <input type="date" id="idea-date"></label></div>
<div class="days" id="idea-days" role="tablist" aria-label="Pick a day"></div>
<div class="dayrow"><h3 id="idea-day-h"></h3><span class="small" id="idea-msg" role="status"></span><button type="button" class="plus" id="idea-plus" aria-label="Add an idea" title="Add an idea">+</button></div>
<ol class="ideas" id="idea-list"></ol>
</section>`;

function pickDay(d){day=d;editing="";adding=false;$("idea-msg").textContent="";lastKey="";window.dash.crumb("create","Ideas · "+label(d,window.dash.state.today));render(window.dash.state)}

function render(S){
  if(!S)return;
  const today=S.today;if(!day)day=addDays(today,1);
  const tail="Ideas · "+label(day,today);if(tail!==lastCrumb){lastCrumb=tail;window.dash.crumb("create",tail)}
  const ideas=S.ideas||[];
  const key=JSON.stringify([ideas,day,editing,adding,notes,S.schedule]);if(key===lastKey)return;
  // Don't redraw under the owner's typing.
  const typing=document.activeElement&&document.activeElement.closest&&document.activeElement.closest("#idea-list input");if(typing)return;
  lastKey=key;
  const max=(S.schedule&&S.schedule.maxPerDay)||3;
  $("ideas-rule").textContent=`A scheduled day makes up to ${max} of its ideas, in this order; the rest move to the next day. A day with no ideas: the AI picks a topic.`;
  $("idea-date").value=day;$("idea-date").min=addDays(today,-7);
  const strip=Array.from({length:7},(_,i)=>addDays(today,i));if(!strip.includes(day))strip.push(day);
  $("idea-days").innerHTML=strip.map(d=>{const n=ideas.filter(i=>i.date===d).length;return `<button type="button" role="tab" aria-selected="${d===day}" data-day="${d}"><b>${esc(label(d,today))}</b><small>${n?n+" idea"+(n===1?"":"s"):"AI picks"}</small></button>`}).join("");
  for(const b of $("idea-days").querySelectorAll("button"))b.onclick=()=>pickDay(b.dataset.day);
  $("idea-day-h").textContent=label(day,today)===day?day:`${label(day,today)} · ${day}`;
  const list=ideas.filter(i=>i.date===day);
  const newRow=adding?`<li class="adding"><input type="text" id="idea-new" maxlength="300" placeholder="A video idea, e.g. What is a REST API, explained with a restaurant" aria-label="New idea"><span class="acts"><button class="main" type="button" id="idea-new-save">Add</button><button type="button" id="idea-new-cancel">Cancel</button></span></li>`:"";
  $("idea-list").innerHTML=(list.length?list.map((i,n)=>{const id=esc(i.id);const can=i.status==="queued";
    const over=can&&list.filter(x=>x.status==="queued").indexOf(i)>=max;
    const body=editing===i.id
      ?`<input type="text" value="${esc(i.text)}" maxlength="300" aria-label="Idea text"><span class="acts"><button class="main" type="button" data-act="save">Save</button><button type="button" data-act="cancel">Cancel</button></span>`
      :`<span class="t">${esc(i.text)}${i.movedFrom?` <span class="small">· moved from ${esc(i.movedFrom)}</span>`:""}${over?' <span class="small">· over the day\'s limit: moves to the next day</span>':""}${i.episode?` <span class="small">· ${esc(i.episode)}</span>`:""}${i.error?`<br><span class="small err">${esc(i.error)}</span>`:""}</span>
        <span class="st ${esc(i.status)}">${esc(STATUS[i.status]||i.status)}</span>
        ${can?`<span class="acts"><button type="button" data-act="edit" aria-label="Edit idea ${n+1}">Edit</button><button type="button" data-act="delete" aria-label="Delete idea ${n+1}">Delete</button></span>`:""}`;
    return `<li data-id="${id}">${body}${notes[i.id]?`<p class="small" role="status">${esc(notes[i.id])}</p>`:""}</li>`}).join("")
    :adding?"":`<li class="empty">No ideas yet. Press + to add one${day>=today?"; otherwise the AI picks a topic":""}.</li>`)+newRow;
  for(const b of $("idea-list").querySelectorAll("button[data-act]"))b.onclick=()=>act(b.closest("li").dataset.id,b.dataset.act,b.closest("li"));
  const nw=$("idea-new");
  if(nw){nw.focus();nw.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();addNew()}if(e.key==="Escape")closeNew()};
    nw.onpaste=e=>{const t=e.clipboardData&&e.clipboardData.getData("text");if(t&&/\n/.test(t.trim())){e.preventDefault();addNew(t)}}; // several lines: several ideas
    $("idea-new-save").onclick=()=>addNew();$("idea-new-cancel").onclick=closeNew}
  const inp=$("idea-list").querySelector("li:not(.adding) input");if(inp){inp.focus();inp.onkeydown=e=>{if(e.key==="Enter")act(editing,"save",inp.closest("li"));if(e.key==="Escape")act(editing,"cancel")}}
}

async function act(id,what,li){
  if(what==="edit"){editing=id;adding=false;lastKey="";return render(window.dash.state)}
  if(what==="cancel"){editing="";lastKey="";document.activeElement.blur();return render(window.dash.state)}
  if(what==="delete"&&!confirm("Delete this idea?"))return;
  try{
    if(what==="save"){const text=li.querySelector("input").value;await postBody(`/api/ideas?action=edit&id=${encodeURIComponent(id)}`,{text});editing=""}
    if(what==="delete")await postBody(`/api/ideas?action=delete&id=${encodeURIComponent(id)}`,{});
    delete notes[id];
  }catch(e){notes[id]=e.message}
  if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
  lastKey="";await poll();render(window.dash.state)
}

/** Saves the new idea and opens an empty row for the next one. */
async function addNew(text){const t=text??$("idea-new").value;const msg=$("idea-msg");
  if(!t.trim()){msg.textContent="Type an idea first.";msg.className="small err";return}
  try{const r=await postBody("/api/ideas",{date:day,text:t});msg.textContent=r.message;msg.className="small ok"}
  catch(e){msg.textContent=e.message;msg.className="small err";return}
  if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
  lastKey="";await poll();render(window.dash.state)}
function closeNew(){adding=false;if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();lastKey="";render(window.dash.state)}
$("idea-plus").onclick=()=>{adding=true;editing="";$("idea-msg").textContent="";lastKey="";if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();render(window.dash.state)};
$("idea-date").onchange=e=>{if(e.target.value)pickDay(e.target.value)};

// ---- Run mode: on demand, or scheduled days + time + a cap ----
const WEEK=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];let lastMode="";
$("create").insertAdjacentHTML("afterbegin",`
<section class="panel" id="mode" aria-labelledby="mode-h">
<h2 id="mode-h" style="font-size:22px">When the agent makes videos</h2>
<div class="seg" role="radiogroup" aria-label="Run mode" style="margin-top:10px">
<button type="button" role="radio" data-mode="scheduled">Scheduled</button>
<button type="button" role="radio" data-mode="on-demand">On demand</button>
</div>
<p class="small" id="mode-help" style="margin-top:8px"></p>
<div id="mode-sched">
<div class="chips" role="group" aria-label="Days">${WEEK.map(d=>`<button type="button" class="chip" data-day="${d}" aria-pressed="false">${d}</button>`).join("")}</div>
<div class="bar" style="margin-top:12px">
<label class="small" for="mode-time">Start at</label><input type="time" id="mode-time" step="300">
<label class="small" for="mode-max">Up to</label><select id="mode-max">${Array.from({length:10},(_,i)=>`<option value="${i+1}">${i+1} video${i?"s":""} a day</option>`).join("")}</select>
</div>
</div>
<p class="small" style="margin-top:10px"><span id="mode-next"></span> <span id="mode-msg" role="status"></span></p>
</section>`);

function renderMode(S){
  const o=S.schedule;if(!o)return;const key=JSON.stringify(o);if(key===lastMode)return;lastMode=key;
  for(const b of document.querySelectorAll("#mode [data-mode]"))b.setAttribute("aria-checked",String(b.dataset.mode===o.mode));
  const sched=o.mode==="scheduled";$("mode-sched").hidden=!sched;
  $("mode-help").textContent=sched
    ?"On the chosen days the agent makes your ideas for that day first (up to the limit); a day without ideas gets one video on a topic the AI picks. Each video waits for your approval on Telegram."
    :"Videos are made only when you press Generate. Ideas wait until you switch back to Scheduled.";
  for(const b of document.querySelectorAll("#mode .chip"))b.setAttribute("aria-pressed",String(o.days.includes(b.dataset.day)));
  if(document.activeElement!==$("mode-time"))$("mode-time").value=o.runAt;
  $("mode-max").value=String(o.maxPerDay);
  const nx=o.next?new Date(o.next):null;
  const overdue=nx&&S.now&&nx.getTime()<=Date.parse(S.now)+1000;
  $("mode-next").textContent=!sched?"":overdue?"Today's videos start at the next tick (within 30 minutes).":nx?`Next: ${nx.toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"})}, ${nx.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}${o.last?` · last started ${o.last}`:""}.`:"Pick at least one day.";
}
async function saveMode(change){const msg=$("mode-msg");
  try{const r=await postBody("/api/schedule",change);msg.textContent=r.message+".";msg.className="ok"}
  catch(e){msg.textContent="Not saved: "+e.message;msg.className="err"}
  lastMode="";await poll()}
for(const b of document.querySelectorAll("#mode [data-mode]"))b.onclick=()=>saveMode({mode:b.dataset.mode});
for(const b of document.querySelectorAll("#mode .chip"))b.onclick=()=>{const S=window.dash.state;if(!S)return;const d=b.dataset.day;const days=S.schedule.days.includes(d)?S.schedule.days.filter(x=>x!==d):[...S.schedule.days,d];saveMode({days})};
$("mode-time").onchange=e=>{if(e.target.value)saveMode({runAt:e.target.value})};
$("mode-max").onchange=e=>saveMode({maxPerDay:Number(e.target.value)});

// ---- Make a video now ----
$("create").insertAdjacentHTML("afterbegin",`
<section class="panel" id="gen" aria-labelledby="gen-h">
<h2 id="gen-h" style="font-size:22px">Make a video now</h2>
<p class="small">Write what the video is about, or leave it empty and the AI picks a topic that's doing well. It waits for your approval like every video.</p>
<label for="gen-prompt" class="small" style="display:block;margin-top:10px">Video prompt (optional)</label>
<textarea id="gen-prompt" rows="2" maxlength="300" placeholder="What is an AI model, in layman's terms"></textarea>
<div class="bar" style="margin-top:8px"><button class="main" type="button" id="gen-go">Generate video</button><button type="button" id="gen-ai">Let AI pick</button><span class="small" id="gen-msg" role="status"></span></div>
</section>`);
async function generate(prompt){const msg=$("gen-msg");
  try{const r=await postBody("/api/generate",{prompt});msg.textContent=r.message+".";msg.className="small ok";$("gen-prompt").value="";
    window.dash.pick("");window.dash.go("runs")}
  catch(e){msg.textContent=e.message;msg.className="small err"}}
$("gen-go").onclick=()=>generate($("gen-prompt").value.trim());
$("gen-ai").onclick=()=>generate("");
window.dash.on(S=>{const busy=!!(S.job||S.autorun);for(const id of ["gen-go","gen-ai"])$(id).disabled=busy;
  const m=$("gen-msg");if(busy&&!m.textContent)m.textContent=S.autorun?`The scheduled videos for ${S.autorun.date} are being made.`:`${S.job.cmd} is running.`;
  if(!busy&&/being made|is running/.test(m.textContent))m.textContent=""});

window.dash.on(renderMode);
window.dash.on(render);
window.dash.onPage("create",()=>{const S=window.dash.state;if(S&&day)window.dash.crumb("create","Ideas · "+label(day,S.today))});
}
