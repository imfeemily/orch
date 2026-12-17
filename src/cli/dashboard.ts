import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Job } from "../daemon/jobs.js";

export async function dashboard(list: () => Promise<Job[]>) {
  const path = "/" + randomUUID() + "/";
  let host: string;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    if (req.method !== "GET" || req.headers.host !== host) return res.writeHead(403).end();
    if (req.url === path) return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    if (req.url !== path + "jobs") return res.writeHead(404).end();
    try {
      const rows = (await list()).map(({ id, status, agent, created, events }) => ({
        id, status, agent, created,
        events: events?.map(({ type, agent, at, outcome, tokens, durationMs }) =>
          ({ type, agent, at, outcome, tokens, durationMs })),
      }));
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(rows));
    } catch {
      res.writeHead(503).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing dashboard address");
  host = "127.0.0.1:" + address.port;
  return { url: "http://" + host + path, server };
}

const page = `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Background jobs · orch</title>
<style>
*{box-sizing:border-box}
body{background:#f3f4f5;color:#202423;font:15px system-ui;margin:0;padding:4vw}
main{max-width:1140px;margin:auto;padding:28px 36px 44px;background:white;border:1px solid #dfe2e0}
header,section,form{display:flex;align-items:center}
header{border-bottom:1px solid #bec4c1;padding-bottom:20px;gap:16px}
strong{font-size:29px;letter-spacing:-1px}
i{width:22px;height:6px;background:#28b447;box-shadow:8px -9px #11943c,-8px 9px #77d781;margin-left:8px}
small{margin-left:auto;font-size:14px}small:before{content:'●';margin-right:8px;color:#159748}
small.off:before{color:#ae382a}
h1{font-size:32px;letter-spacing:-1px}
section{border:1px solid #cfd5d2;border-radius:7px;margin-bottom:26px;padding:10px 0}
section div{flex:1;padding:6px 24px;color:#535956}
section div+div{border-left:1px solid #ddd}
b{display:block;font-size:32px;color:#191d1b;margin-top:5px}
form{gap:12px;margin-bottom:14px}
input,select{border:1px solid #bbc3bf;background:white;font:inherit;border-radius:6px;padding:10px 12px;min-width:0}
input{width:340px}select{width:175px}
table{width:100%;border-collapse:collapse;text-align:left}
th,td{padding:11px 10px;border-bottom:1px solid #dbe0de}
th{font-weight:550;border-color:#a4aea8}
td:nth-child(2){font:14px monospace;overflow-wrap:anywhere}
span{background:#edf0ef;padding:3px 10px;border-radius:20px;font-size:13px;font-weight:550}
.ok{background:#ddf7e4;color:#12602c}.running{background:#e0efff;color:#174881}.failed,.interrupted{background:#fde3de;color:#953126}
summary{cursor:pointer;color:#235b41}
details div{font:12px system-ui;margin:6px 0;color:#48554e}
p{color:#626b65;font-size:13px}
@media(max-width:720px){body{padding:0}main{padding:18px 12px}section div{padding:6px;font-size:12px}b{font-size:23px}td,th{padding:9px 3px;font-size:12px}td:nth-child(2){font-size:11px}span{padding:3px 5px;font-size:11px}h1{font-size:26px}}
</style>
<main><header><i></i><strong>orch</strong><small>Connecting</small></header>
<h1>Background jobs</h1>
<section><div>Total<b>–</b></div><div>Running<b>–</b></div><div>Completed<b>–</b></div><div>Failed<b>–</b></div></section>
<form><input type="search" placeholder="Search by job ID or agent" aria-label="Search jobs"><select aria-label="Status"><option value="">All statuses</option></select></form>
<table><thead><tr><th>Status</th><th>Job ID</th><th>Agent</th><th>Created</th></tr></thead><tbody></tbody></table><p></p><footer></footer></main>
<script>
const $=s=>document.querySelector(s), search=$('input'), filter=$('select'), body=$('tbody');
let rows=[];
const expanded=new Set();
$('form').onsubmit=e=>e.preventDefault();
function render(){
  body.replaceChildren();
  const filtered=rows.filter(j=>(!filter.value||j.status===filter.value)&&
    (j.id+' '+(j.agent||'')).toLowerCase().includes(search.value.toLowerCase()));
  for(const j of filtered){
    const row=body.insertRow(), pill=document.createElement('span');
    pill.textContent=j.status==='ok'?'completed':j.status;
    pill.className=j.status;
    row.insertCell().append(pill);
    const details=document.createElement('details'), summary=document.createElement('summary');
    summary.textContent=j.id;
    details.append(summary);
    details.open=expanded.has(j.id);
    details.ontoggle=()=>{if(details.isConnected)details.open?expanded.add(j.id):expanded.delete(j.id)};
    row.insertCell().append(details);
    for(const e of j.events||[]){
      const line=document.createElement('div');
      line.textContent=[new Date(e.at).toLocaleTimeString(),e.agent,e.outcome||e.type,
        e.durationMs!=null?e.durationMs+' ms':'', e.tokens!=null?e.tokens+' tokens':''].filter(Boolean).join(' · ');
      details.append(line);
    }
    if(!j.events?.length)details.append('No attempts yet');
    for(const value of [j.agent||'–',new Date(j.created).toLocaleString()]) row.insertCell().textContent=value;
  }
  $('p').textContent=rows.length?filtered.length+' of '+rows.length+' recent jobs · Refreshes every 3 seconds':'No saved jobs yet. Start a task with orch run --background.';
}
search.oninput=filter.onchange=render;
async function refresh(){
  try{
    const response=await fetch('jobs');
    if(!response.ok)throw Error();
    rows=await response.json();
    for(const {status} of rows)if(!Array.from(filter.options).some(o=>o.value===status))filter.add(new Option(status==='ok'?'completed':status,status));
    document.querySelectorAll('b').forEach((b,i)=>b.textContent=rows.filter(j=>!i||j.status===['','running','ok','failed'][i]).length);
    const usage=rows.flatMap(j=>j.events||[]).filter(e=>e.tokens!=null);
    $('footer').textContent=usage.length?['claude','codex'].map(name=>name+' · '+usage.filter(e=>e.agent===name).reduce((n,e)=>n+e.tokens,0).toLocaleString()+' reported tokens').join('     /     '):'';
    $('small').className='';$('small').textContent='Local daemon';render();
  }catch{$('small').className='off';$('small').textContent='Disconnected'}
  setTimeout(refresh,3000);
}
refresh();
</script>`;
