// Video generation page: the live terminal. Streams the running job's output (or the last one) from /api/log.
{
const {esc}=window.dash;const $=id=>document.getElementById(id);
let source="",next=0,live=false,timer=0,stuck=true,busy=false;
const out=$("term-out");
const ANSI=/\x1b\[[0-9;]*[A-Za-z]/g;
const MAX_LINES=2000;

/** One output line, coloured by what it is: steps bright, errors red, costs dim. */
function line(t){
  const s=t.replace(ANSI,"");
  let cls="";
  if(/^> \S/.test(s)||/^Run \d{4}-\d{2}-\d{2}/.test(s))cls="step";
  else if(/\b(failed|error|FAILED|Error)\b|^\s*at /.test(s))cls="bad";
  else if(/^Done\b|\bmade e\d+|approved|upload pack/.test(s))cls="good";
  else if(/^\s*cost:|\$\d+\.\d\d/.test(s))cls="dim";
  else if(/^autorun:/.test(s))cls="auto";
  const shown=cls==="step"?s.replace(/^> /,""):s; // the ▶ marker replaces the CLI's "> "
  return `<span class="ln${cls?" "+cls:""}">${esc(shown)||" "}</span>`;
}

function append(text,reset){
  if(reset)out.innerHTML="";
  if(!text)return;
  for(const ph of out.querySelectorAll(".ph"))ph.remove();
  const parts=text.replace(/\r\n?/g,"\n").split("\n");
  // The last part may be a line still being written: keep it with the next chunk.
  const tail=out.lastElementChild&&out.lastElementChild.dataset.open==="1"?out.lastElementChild:null;
  if(tail){parts[0]=tail.textContent+parts[0];tail.remove()}
  const html=parts.map((p,i)=>i===parts.length-1?(p?line(p).replace('<span class="ln','<span data-open="1" class="ln'):""):line(p)).join("");
  out.insertAdjacentHTML("beforeend",html);
  while(out.childElementCount>MAX_LINES)out.firstElementChild.remove();
}

function header(b){
  $("term").classList.toggle("live",b.live);
  $("term-state").textContent=b.live?"LIVE":"idle";
  $("term-title").textContent=b.title||"";
  const t=b.started?new Date(b.started):null;
  $("term-meta").textContent=t?(b.live?"since ":"at ")+t.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"}):"";
  if(!out.childElementCount&&!b.text)out.innerHTML=`<span class="ln dim ph">${b.source?"No output yet.":"Nothing has run yet. Press Run, or Generate on Create videos."}</span>`;
}

async function tick(){
  if(busy)return;busy=true;
  try{
    const r=await fetch(`/api/log?since=${next}&source=${encodeURIComponent(source)}`);
    const b=await r.json();
    const reset=b.reset||b.source!==source;
    append(b.text,reset);
    source=b.source;next=b.next;live=b.live;
    header(b);
    if(stuck)out.scrollTop=out.scrollHeight;
  }catch(e){/* the state poll already says when the server is gone */}
  finally{busy=false;schedule()}
}
function schedule(){clearTimeout(timer);if(window.dash.page==="runs")timer=setTimeout(tick,live?1000:4000)}

out.addEventListener("scroll",()=>{stuck=out.scrollTop+out.clientHeight>=out.scrollHeight-24;$("term-jump").hidden=stuck});
$("term-jump").onclick=()=>{stuck=true;out.scrollTop=out.scrollHeight;$("term-jump").hidden=true};
$("term-copy").onclick=async()=>{try{await navigator.clipboard.writeText(out.innerText);$("term-copy").textContent="Copied"}catch(e){$("term-copy").textContent="Copy failed"}setTimeout(()=>$("term-copy").textContent="Copy",1500)};
window.dash.onPage("runs",()=>{clearTimeout(timer);tick()});
// A job that starts or ends shows at once, not at the next idle poll.
let lastJob="";window.dash.on(S=>{const k=JSON.stringify([S.job&&S.job.started,S.autorun&&S.autorun.pid]);if(k!==lastJob){lastJob=k;if(window.dash.page==="runs"){clearTimeout(timer);tick()}}});
}
