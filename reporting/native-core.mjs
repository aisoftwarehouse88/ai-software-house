function parseSession(lines,root){
 const norm=s=>typeof s==="string"?s.replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase():"";
 const base=norm(root), inside=s=>{const p=norm(s);return !!base&&(p===base||p.startsWith(base+"/"))&&!p.split("/").some(x=>x===".."||x===".");};
 let meta;try{meta=JSON.parse(lines[0].replace(/^\uFEFF/,""));}catch{return {status:"unclassified"}}
 if(meta.type!=="session_meta"||!inside(meta.payload?.cwd))return {status:"outside_or_unclassified"};
 const id=meta.payload.id;
 if(typeof id!=="string"||!/^[0-9a-f-]{36}$/i.test(id))return {status:"invalid_session_id"};
 const spawn=meta.payload.source?.subagent?.thread_spawn;
 const fork=meta.payload.forked_from_id;
 const parentId=spawn?.parent_thread_id;
 const isFork=Boolean(fork||parentId||meta.payload.parent_thread_id);
 if(isFork&&(!parentId||!fork||fork!==parentId||parentId===id||!/^[0-9a-f-]{36}$/i.test(parentId)||(meta.payload.parent_thread_id&&meta.payload.parent_thread_id!==parentId)))return {status:"unverified_fork_metadata",id};
 let inheritedMeta=0;
 let last=null, events=0,models=new Set(), errors=0;
 const keys=["input_tokens","cached_input_tokens","output_tokens","reasoning_output_tokens","total_tokens"];
 for(const line of lines.slice(1)){
  if(!line.trim())continue;
  let e;try{e=JSON.parse(line);}catch{errors++;continue;}
  if(e.type==="session_meta"){
   if(!inside(e.payload?.cwd))return {status:"mixed_session_metadata",id};
   if(e.payload?.id!==id){
    // Child rollouts may carry one embedded parent header before usage starts.
    // Only permit a declared direct parent, not arbitrary other session IDs.
    if(!isFork||e.payload?.id!==parentId||norm(e.payload.cwd)!==norm(meta.payload.cwd)||events!==0||inheritedMeta!==0)return {status:"mixed_session_metadata",id};
    inheritedMeta++;
   }
  }
  if(e.type==="turn_context"){
   if(!inside(e.payload?.cwd))return {status:"mixed_or_unknown_workspace",id};
   if(typeof e.payload?.model==="string"&&/^[a-zA-Z0-9._-]{1,100}$/.test(e.payload.model))models.add(e.payload.model);
  }
  if(e.payload?.type!=="token_count")continue;
  const u=e.payload.info?.total_token_usage;if(!u)continue;
  if(keys.some(k=>!Number.isSafeInteger(u[k])||u[k]<0)||u.cached_input_tokens>u.input_tokens||u.reasoning_output_tokens>u.output_tokens||u.input_tokens+u.output_tokens!==u.total_tokens)return {status:"invalid_usage",id};
  if(last&&keys.some(k=>u[k]<last[k]))return {status:"counter_decrease",id};
  last=Object.fromEntries(keys.map(k=>[k,u[k]]));events++;
 }
 if(errors)return {status:"parse_error",id};
 if(isFork&&inheritedMeta!==1)return {status:"unverified_fork_metadata",id};
 if(!last)return {status:"no_usage",id};
 return {status:"ok",id,parent_id:isFork?parentId:null,embedded_parent_headers:inheritedMeta,workspace:meta.payload.cwd.replace(/\\/g,"/").slice(base.length).replace(/^\//,""),models:[...models].sort(),events,input:last.input_tokens,cached:last.cached_input_tokens,output:last.output_tokens,reasoning:last.reasoning_output_tokens,total:last.total_tokens};
}

function summarize(rows,ledger,rates){
 const seen=new Set(),duplicates=new Set();for(const r of rows.filter(r=>r.status==="ok")){if(seen.has(r.id))duplicates.add(r.id);seen.add(r.id);}
 const candidates=rows.filter(r=>r.status==="ok"&&!duplicates.has(r.id));
 // Direct child must have a unique valid standalone parent in the same workspace.
 // Nested ancestry is not supported by this V1 collector.
 const rejectedForks=candidates.filter(r=>r.parent_id&&!candidates.some(p=>p.id===r.parent_id&&!p.parent_id&&p.workspace.toLowerCase()===r.workspace.toLowerCase()));
 const valid=candidates.filter(r=>!rejectedForks.includes(r));
 const alias={"011-01":"01a24b79-c10a-7343-9221-6e1a0e4c3666","011-02":"01a24b7d-f67a-7c71-91e7-fc2974b5a9fa","013-01":"01a24bbf-8034-7d22-b099-cb36b7200a39","016-fs-parent":"01a24c31-7d97-7232-bc5c-8bf4ee644944","016-fs-designer":"01a24c31-e11c-7780-b033-942796d9fe72","016-fs-dev":"01a24c32-94cf-79e2-8e66-adaaab7b75c6"};
 const fields=["input","cached","output","reasoning","total"];
 const sum=(items,k)=>items.reduce((a,r)=>a+r[k],0);
 const groups=new Map();
 for(const l of ledger){const id=alias[l.thread]||l.thread;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(l);}
 const matches=[],unmatched=[],mismatch=[];
 for(const [id,ls] of groups){
  const r=valid.find(x=>x.id===id);if(!r){unmatched.push({id,records:ls.map(x=>x.id)});continue;}
  const diffs=fields.filter(k=>ls.every(x=>Number.isSafeInteger(x[k]))&&sum(ls,k)!==r[k]);
  if(ls.some(x=>x.model)&&r.models.length===1&&ls.some(x=>x.model!==r.models[0]))diffs.push("model_context");
  (diffs.length?mismatch:matches).push({id,records:ls.map(x=>x.id),scope:ls[0].scope,role:ls[0].role,total:r.total,diffs});
 }
 const additions=valid.filter(r=>!groups.has(r.id));
 let estimated=0,priced=0;for(const r of valid){const rate=r.models.length===1?rates[r.models[0]]:null;if(rate){estimated+=((r.input-r.cached)*rate[0]+r.cached*rate[1]+r.output*rate[2])/1e6;priced++;}}
 return {schema:"ASH-020-native-inventory-0.1",session_count:valid.length,token_events:sum(valid,"events"),totals:Object.fromEntries(fields.map(k=>[k,sum(valid,k)])),duplicates:[...duplicates],excluded:[...rows.filter(r=>r.status!=="ok"),...rejectedForks.map(()=>({status:"unverified_fork_parent"}))].reduce((a,r)=>(a[r.status]=(a[r.status]||0)+1,a),{}),reconciliation:{historical_records:ledger.length,matched_sessions:matches.length,matched_tokens:sum(matches,"total"),matches,unmatched,mismatch,additional_sessions:additions.map(r=>({id:r.id,workspace:r.workspace,total:r.total})),additional_tokens:sum(additions,"total"),fork_observations:valid.filter(r=>r.parent_id).map(r=>({id:r.id,parent_id:r.parent_id,total:r.total,evidence:matches.some(m=>m.id===r.id)?"matches_historical_audited_summary":"native_snapshot_only"}))},api_equivalent_estimate:{known_subtotal_usd:Math.round(estimated*1e10)/1e10,priced_sessions:priced,unpriced_sessions:valid.length-priced,actual_charge_usd:null},limitations:["Cumulative snapshots counted once per unique session, not per event; fork-inherited usage and incomplete logs are not proven absent. Matched child totals agree with prior audited summaries; unmatched child snapshots are provisional and not proof of unique billed usage.","Model from turn_context is context/configuration, not billing proof. Mixed or unknown models are unpriced.","Historical alias mapping uses audited totals and workspace evidence; new sessions are not automatically assigned roles.","No raw prompts, messages, credentials or absolute workspace paths exported."],sessions:valid};
}

const fixtures=()=>{const root="C:/ASH",id="01a25123-ca7a-7461-8414-097123aadf84",m=JSON.stringify({type:"session_meta",payload:{id,cwd:root}}),t=JSON.stringify({type:"turn_context",payload:{cwd:root,model:"gpt-6-luna"}}),u=(i,c,o,r)=>JSON.stringify({type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:i,cached_input_tokens:c,output_tokens:o,reasoning_output_tokens:r,total_tokens:i+o}}}});return {root,id,m,t,u}}

function selfTest(){
 const {root,id,m,t,u}=fixtures(), tests=[];const check=(name,pass)=>{if(!pass)throw Error(name);tests.push(name)};
 const good=parseSession([m,t,u(5,0,1,0),u(10,5,2,1)],root);
 check("cumulative latest only",good.total===12&&good.events===2);
 check("cached and reasoning subsets",good.cached===5&&good.reasoning===1);
 check("outside excluded",parseSession([m,t,u(5,0,1,0)],root+"-other").status==="outside_or_unclassified");
 check("bad JSON excluded",parseSession([m,t,"{",u(5,0,1,0)],root).status==="parse_error");
 check("decrease excluded",parseSession([m,t,u(10,5,2,1),u(5,0,1,0)],root).status==="counter_decrease");
 check("invalid subset excluded",parseSession([m,t,u(5,6,1,0)],root).status==="invalid_usage");
 check("mixed workspace excluded",parseSession([m,JSON.stringify({type:"turn_context",payload:{cwd:"C:/other"}}),u(5,0,1,0)],root).status==="mixed_or_unknown_workspace");
 check("duplicate session excluded",summarize([good,good],[],{}).session_count===0);
 const ledger=[{id:"1",thread:id,model:"gpt-6-luna",scope:"test",role:"test",input:5,cached:0,output:1,reasoning:0,total:6},{id:"2",thread:id,model:"gpt-6-luna",scope:"test",role:"test",input:5,cached:5,output:1,reasoning:1,total:6}];
 check("resumed segment reconciliation",summarize([good],ledger,{}).reconciliation.matched_tokens===12);
 check("mismatch flagged",summarize([good],[{...ledger[0],total:7}],{}).reconciliation.mismatch.length===1);
 check("mixed model unpriced",summarize([{...good,models:["a","b"]}],[],{a:[1,1,1]}).api_equivalent_estimate.unpriced_sessions===1);
 const parentId="01a24bc9-f0c4-76b2-b802-233e7081f67e";
 const child=JSON.stringify({type:"session_meta",payload:{id,cwd:root,forked_from_id:parentId,parent_thread_id:parentId,source:{subagent:{thread_spawn:{parent_thread_id:parentId}}}}});
 const ph=JSON.stringify({type:"session_meta",payload:{id:parentId,cwd:root,source:"exec"}});
 const forked=parseSession([child,ph,t,u(5,0,1,0)],root);
 check("declared parent header accepted",forked.status==="ok"&&forked.parent_id===parentId&&forked.total===6);
 check("undeclared parent rejected",parseSession([m,ph,t,u(5,0,1,0)],root).status==="mixed_session_metadata");
 check("unrelated embedded header rejected",parseSession([child,JSON.stringify({type:"session_meta",payload:{id:"01a24bca-0cf7-70c1-8736-0357c521bbfe",cwd:root}}),t,u(5,0,1,0)],root).status==="mixed_session_metadata");
 check("outside parent rejected",parseSession([child,JSON.stringify({type:"session_meta",payload:{id:parentId,cwd:"C:/elsewhere"}}),t,u(5,0,1,0)],root).status==="mixed_session_metadata");
 check("late embedded parent rejected",parseSession([child,t,u(5,0,1,0),ph],root).status==="mixed_session_metadata");
 check("missing parent header rejected",parseSession([child,t,u(5,0,1,0)],root).status==="unverified_fork_metadata");
 check("multiple parent headers rejected",parseSession([child,ph,ph,t,u(5,0,1,0)],root).status==="mixed_session_metadata");
 check("standalone parent required",summarize([forked],[],{}).excluded.unverified_fork_parent===1);
 const parentRow=parseSession([ph,t,u(10,5,2,1)],root);
 const forkReport=summarize([forked,parentRow],[],{});
 check("verified lineage inventory counted",forkReport.session_count===2&&forkReport.totals.total===18);
 check("new fork marked provisional",forkReport.reconciliation.fork_observations[0].evidence==="native_snapshot_only");
 return tests;
}
export {parseSession,summarize,selfTest};
