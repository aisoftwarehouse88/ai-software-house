function parseFreshCli(raw,meta){
 const e=raw.trim().split(/\r?\n/).map(x=>JSON.parse(x)), starts=e.filter(x=>x.type==="thread.started"), ends=e.filter(x=>x.type==="turn.completed");
 if(meta.fresh!==true||starts.length!==1||ends.length!==1||e.some(x=>x.type==="turn.failed"||x.type==="error"))throw Error("CLI import requires evidenced fresh single completed turn; resumed/failed logs need native response records or audited summary");
 const u=ends[0].usage;if(!u)throw Error("missing CLI usage");
 return {...meta,thread:starts[0].thread_id,granularity:"session_summary",kind:"direct_cli",input:u.input_tokens??null,cached:u.cached_input_tokens??null,output:u.output_tokens??null,reasoning:u.reasoning_output_tokens??null,total:Number.isSafeInteger(u.input_tokens)&&Number.isSafeInteger(u.output_tokens)?u.input_tokens+u.output_tokens:null,actual_charge_usd:null};
}

function buildReport(c,e,extra=[]){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const stable=x=>JSON.stringify(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)));
 const integer=x=>x===null||(Number.isSafeInteger(x)&&x>=0);
 const repair=parseFreshCli(e.repair,{id:"018-repair",scope:"stillform",role:"Repair",model:"gpt-6-luna",source:"bugfix/evidence/repair-1/codex.jsonl; configured Luna Low, native unverified",fresh:true});
 const ru=e.repairUsage;assert(ru.exit_code===0&&ru.turns.length===1,"repair execution mismatch");for(const [a,b] of [["input","input_tokens"],["cached","cached_input_tokens"],["output","output_tokens"],["reasoning","reasoning_output_tokens"]])assert(repair[a]===ru.turns[0][b],"repair usage cross-check mismatch "+a);
 const unique=new Map(),threads=new Map();
 for(const row of [...c.ledger,repair,...extra]){
  assert(row.id&&row.thread&&row.source&&row.scope&&row.role&&row.model,"usage identity/provenance missing");
  assert(["session_summary","response"].includes(row.granularity),"invalid granularity");
  if(row.granularity==="response")assert(typeof row.response_id==="string"&&row.response_id.length>0,"response identity missing");
  for(const k of ["input","cached","output","reasoning","total"])assert(integer(row[k]),"invalid "+k+" in "+row.id);
  assert(row.input===null||row.cached===null||row.cached<=row.input,"cached exceeds input");
  assert(row.output===null||row.reasoning===null||row.reasoning<=row.output,"reasoning exceeds output");
  assert(row.input===null||row.output===null||row.total===row.input+row.output,"total must equal input+output");
  assert(row.actual_charge_usd===null||(Number.isFinite(row.actual_charge_usd)&&row.actual_charge_usd>=0&&row.billing_source),"actual charge requires billing evidence");
  const key=row.granularity==="response"?row.thread+":"+row.response_id:row.thread+":"+(row.segment??"all");
  if(unique.has(key)){const prior=unique.get(key);for(const k of ["scope","role","model","input","cached","output","reasoning","total","actual_charge_usd","granularity","billing_source"])assert(prior[k]===row[k],"conflicting duplicate "+key);continue;}
  const prior=threads.get(row.thread)||[];assert(!prior.some(x=>x.granularity!==row.granularity||row.granularity==="session_summary"&&(!x.segment||!row.segment)),"overlapping session/response totals "+row.thread);prior.push(row);threads.set(row.thread,prior);unique.set(key,row);
 }
 const rows=[...unique.values()].map(row=>{const rate=c.rates.models[row.model];const estimate=rate&&[row.input,row.cached,row.output].every(x=>x!==null)?((row.input-row.cached)*rate[0]+row.cached*rate[1]+row.output*rate[2])/1e6:null;return {...row,api_equivalent_usd:estimate===null?null:Number(estimate.toFixed(9)),estimate_model_basis:row.kind==="historical_native_summary"?"historical native audit":"reported/configured model; not independently native-verified"};});
 const sum=rs=>{let result={records:rs.length};for(const k of ["input","cached","output","reasoning","total","api_equivalent_usd","actual_charge_usd"]){const known=rs.filter(r=>r[k]!==null);result[k]={known_subtotal:known.length?Number(known.reduce((a,r)=>a+r[k],0).toFixed(9)):null,records_with_value:known.length,records_missing:rs.length-known.length};}return result};
 const by=key=>Object.fromEntries([...new Set(rows.map(r=>r[key]))].sort().map(k=>[k,sum(rows.filter(r=>r[key]===k))]));
 const checkQA=(q,n)=>{assert(q.status==="PASS"&&q.tests.length===n,"QA not pass or count mismatch");assert(new Set(q.tests.map(t=>t.name)).size===n,"duplicate test names");assert(q.tests.every(t=>t.status==="PASS"),"failed test");assert(q.counts.PASS===n&&["FAIL","BLOCKED","NOT_RUN"].every(k=>q.counts[k]===0),"QA counts mismatch");assert(q.ai_model_calls===0,"deterministic QA model count mismatch");};
 checkQA(e.local,33);checkQA(e.online,33);checkQA(e.retest,33);
 const hashes=stable(e.manifest.source_sha256);assert(Object.keys(e.manifest.source_sha256).length===10,"source manifest count");
 for(const k of ["local","online","smoke","loop","retest"])assert(stable(e[k].source_sha256)===hashes,"source hash mismatch "+k);
 const names=q=>q.tests.map(t=>t.name).sort().join("|");assert(names(e.local)===names(e.online)&&names(e.local)===names(e.retest),"QA test names differ");
 assert(e.smoke.status==="PASS"&&e.smoke.tests.length===10&&new Set(e.smoke.tests.map(t=>t.file)).size===10&&e.smoke.tests.every(t=>t.status==="PASS"&&e.manifest.source_sha256[t.file]===t.sha256)&&e.smoke.ai_model_calls===0,"smoke integrity failure");
 assert(e.smoke.preview_url===c.preview_url&&e.online.preview_url===c.preview_url&&e.smoke.commit===e.manifest.source_commit,"deployment version/URL mismatch");
 assert(e.failed.status==="FAIL"&&e.failed.counts.FAIL>0&&e.loop.status==="PASS"&&e.loop.original_unchanged===true&&e.loop.repair_attempts===1&&e.loop.max_attempts===1&&e.loop.history.some(h=>h.event==="QA"&&h.status==="FAIL")&&e.loop.history.some(h=>h.event==="PATCH"&&h.status==="APPLIED"),"repair evidence mismatch");
 return {schema:"ASH-020-report-0.1",project:c.project,fixture:c.fixture,baseline_commit:c.baseline_commit,deployed_source_commit:e.manifest.source_commit,preview_url:c.preview_url,delivery:{local_qa:"33/33 PASS",online_qa:"33/33 PASS",smoke:"10/10 PASS",repair:"injected FAIL → one actual patch → 33/33 PASS",source_maps_agree:10,original_unchanged:true,local_seconds:e.local.duration_seconds,online_seconds:e.online.duration_seconds,production:"not deployed",evidence_paths:["qa/evidence/stillform-http.json","bugfix/evidence/qa-0/qa-report.json","bugfix/evidence/qa-1/qa-report.json","bugfix/evidence/loop-report.json","deployment/evidence/online-smoke.json","deployment/evidence/online-browser-qa.json"]},usage:{scope:"known measured records only, not complete lifetime total",summary:sum(rows),by_scope:by("scope"),by_role:by("role"),by_model:by("model"),by_source_kind:by("kind"),rows,missing:c.missing,actual_billing_status:"unknown; no additional spend authorized; free plan observed previously; no invoice verification",subscription_allocation_usd:null,quota_attribution:"unknown",rates:c.rates},autonomy:c.autonomy,provenance:{roadmap:c.roadmap,baseline_commit:c.baseline_commit,raw_log_coverage:"Only repair CLI re-read directly; historical summary rows are previously audited records. No native raw parser claimed. Native normalized response input requires trusted thread/response IDs; replacing a historical aggregate requires removing its overlapping rows."}};
}

function markdown(r){
 const f=x=>x===null?"UNKNOWN":String(x),s=r.usage.summary, line=(k,x)=>`| ${k} | ${f(x.known_subtotal)} | ${x.records_with_value}/${s.records} |`;
 return `# ASH-020 — Delivery and autonomy report\n\nBaseline: \`${r.baseline_commit}\`  \nDeployed source: \`${r.deployed_source_commit}\`  \nPreview: ${r.preview_url}\n\n## Delivery evidence\n\n${Object.entries(r.delivery).filter(([k])=>k!=="evidence_paths").map(([k,v])=>`- ${k}: ${v}`).join("\n")}\n\n${r.delivery.evidence_paths.map(p=>`- [${p}](../${p})`).join("\n")}\n\n## Known measured usage (NOT a full project total)\n\n| Metric | Known subtotal | Records with value |\n|---|---:|---:|\n${Object.entries(s).filter(([k])=>k!=="records").map(([k,x])=>line(k,x)).join("\n")}\n\n| Scope | Recorded total tokens | API-equivalent USD |\n|---|---:|---:|\n${Object.entries(r.usage.by_scope).map(([k,v])=>`| ${k} | ${f(v.total.known_subtotal)} | ${f(v.api_equivalent_usd.known_subtotal)} |`).join("\n")}\n\nCached input is included in input; reasoning is included in output. No double counting. Reference rates dated ${r.usage.rates.as_of}; estimates are not actual charges. ${r.usage.actual_billing_status}. Source-kind coverage: ${Object.entries(r.usage.by_source_kind).map(([k,v])=>`${k}: ${v.records}`).join("; ")}. Full per-role/model/record breakdown in report.json.\n\n## Missing coverage\n\n${r.usage.missing.map(x=>"- "+x).join("\n")}\n\n## Autonomy / UAT\n\n${Object.entries(r.autonomy).map(([k,v])=>`### ${k}\n\n${v.map(x=>"- "+x).join("\n")}`).join("\n\n")}\n\n## Provenance\n\n${r.provenance.roadmap}\n\n${r.provenance.raw_log_coverage}\n`;
}

function selfTest(c,e){
 const clone=x=>JSON.parse(JSON.stringify(x)), results=[];
 function test(name,fn){try{fn();results.push({name,status:"PASS"})}catch(x){results.push({name,status:"FAIL",detail:String(x)})}}
 function eq(a,b){if(a!==b)throw Error(`${a} !== ${b}`)}
 function rejects(fn){let rejected=false;try{fn()}catch{rejected=true}if(!rejected)throw Error("expected rejection")}
 const actual=buildReport(c,e);
 test("historical ASH-014 reconciliation",()=>eq(actual.usage.rows.filter(x=>x.id.startsWith("014")).reduce((a,x)=>a+x.total,0),504297));
 test("historical FreshSpace initial native reconciliation",()=>eq(actual.usage.rows.filter(x=>["016-fs-parent","016-fs-designer","016-fs-dev"].includes(x.id)).reduce((a,x)=>a+x.total,0),783539));
 test("resumed BC and PM incremental totals",()=>{eq(actual.usage.rows.filter(x=>x.id.startsWith("016-bc")).reduce((a,x)=>a+x.total,0),57037);eq(actual.usage.rows.filter(x=>x.id.startsWith("016-pm")).reduce((a,x)=>a+x.total,0),46806)});
 test("actual evidence and repair CLI",()=>{eq(actual.delivery.source_maps_agree,10);eq(actual.usage.rows.find(x=>x.id==="018-repair").total,17105)});
 test("unknown reasoning and billing not coerced to zero",()=>{eq(actual.usage.summary.reasoning.records_missing,1);eq(actual.usage.summary.actual_charge_usd.known_subtotal,null)});
 test("exact duplicate excluded",()=>eq(buildReport(c,e,[c.ledger[0]]).usage.summary.records,actual.usage.summary.records));
 test("conflicting duplicate rejected",()=>rejects(()=>buildReport(c,e,[{...c.ledger[0],input:1,total:20}])));
 test("overlapping native response and session rejected",()=>rejects(()=>buildReport(c,e,[{...c.ledger[0],granularity:"response",response_id:"r1"}])));
 test("native normalized response dedup",()=>{const a={...c.ledger[0],id:"new",thread:"new-thread",granularity:"response",response_id:"r1",reasoning:0};eq(buildReport(c,e,[a,{...a,id:"duplicate-copy"}]).usage.summary.records,actual.usage.summary.records+1)});
 test("invalid cached rejected",()=>{let a=clone(c);a.ledger[0].cached=a.ledger[0].input+1;rejects(()=>buildReport(a,e))});
 test("invalid reasoning rejected",()=>{let a=clone(c);a.ledger[0].reasoning=20;rejects(()=>buildReport(a,e))});
 test("bad total rejected",()=>{let a=clone(c);a.ledger[0].total++;rejects(()=>buildReport(a,e))});
 test("missing token field stays unknown",()=>{let a=clone(c);a.ledger[0].cached=null;eq(buildReport(a,e).usage.summary.cached.records_missing,1)});
 test("actual charge without billing source rejected",()=>{let a=clone(c);a.ledger[0].actual_charge_usd=0;rejects(()=>buildReport(a,e))});
 test("corrupt QA counts rejected",()=>{let a=clone(e);a.online.counts.PASS=32;rejects(()=>buildReport(c,a))});
 test("changed source hash rejected",()=>{let a=clone(e);a.online.source_sha256["index.html"]="bad";rejects(()=>buildReport(c,a))});
 test("wrong preview rejected",()=>{let a=clone(e);a.smoke.preview_url="https://example.invalid";rejects(()=>buildReport(c,a))});
 test("resumed CLI refused",()=>rejects(()=>parseFreshCli(e.repair,{fresh:false})));
 test("duplicate smoke row rejected",()=>{let a=clone(e);a.smoke.tests[1]=a.smoke.tests[0];rejects(()=>buildReport(c,a))});
 test("repair cross-check mismatch rejected",()=>{let a=clone(e);a.repairUsage.turns[0].input_tokens++;rejects(()=>buildReport(c,a))});
 test("cached estimate formula",()=>{let row=actual.usage.rows.find(x=>x.id==="011-02");eq(row.api_equivalent_usd,Number(((22508-7296)*2/1e6+7296*.1/1e6+8*10/1e6).toFixed(9)))});
 return results;
}

export {parseFreshCli,buildReport,markdown,selfTest};
