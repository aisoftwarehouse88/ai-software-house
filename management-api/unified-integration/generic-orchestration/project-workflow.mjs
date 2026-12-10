// Trusted local fixture orchestration on top of the existing 5.1.0 service.
// No model dispatch, command execution, remote writes or deployment.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import fs from 'node:fs';import path from 'node:path';
const sha=b=>createHash('sha256').update(b).digest('hex'),hash=x=>sha(JSON.stringify(x));
const check=(v,m)=>{if(!v)throw Error(m)},key=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
export function planIntake(x){
 check(exact(x,['project','task','brief','requiredCopy','maxRoleCalls','maxRepairs','mode','extraSpendAuthorizedMYR'])&&key(x.project)&&key(x.task)&&text(x.brief,8000)&&Array.isArray(x.requiredCopy)&&x.requiredCopy.length>0&&x.requiredCopy.length<=16&&x.requiredCopy.every(t=>text(t,300))&&new Set(x.requiredCopy).size===x.requiredCopy.length&&Number.isInteger(x.maxRoleCalls)&&x.maxRoleCalls>=2&&x.maxRoleCalls<=8&&Number.isInteger(x.maxRepairs)&&x.maxRepairs>=0&&x.maxRepairs<=3&&x.mode==='fixture'&&x.extraSpendAuthorizedMYR===0,'invalid_intake');
 const intake={project:x.project,task:x.task,brief:x.brief,requiredCopy:[...x.requiredCopy],maxRoleCalls:x.maxRoleCalls,maxRepairs:x.maxRepairs,mode:'fixture',extraSpendAuthorizedMYR:0};
 return {intake,pin:hash(intake),plan:{project:x.project,task:x.task,mode:'fixture',author:'frontend-developer',reviewer:'qa-reviewer',gates:['required-copy','html-envelope']},steps:[{id:'develop',role:'frontend-developer',dependsOn:[]},{id:'check',role:'deterministic-checker',dependsOn:['develop']},{id:'review',role:'qa-reviewer',dependsOn:['check']}]};
}
export function intakeConfig(requests,token){check(Array.isArray(requests)&&requests.length>0&&requests.length<=64&&hex(token),'invalid_intake_config');const entries=requests.map(planIntake);check(new Set(entries.map(x=>x.intake.project+'/'+x.intake.task)).size===entries.length,'duplicate_intake');return {entries,evidenceConfig:{token,plans:entries.map(e=>e.plan),scopes:entries.map(e=>({project:e.plan.project,task:e.plan.task}))}}}
function verifyHtml(bytes,copy){const s=bytes.toString('utf8');return [
 {gate:'required-copy',status:copy.every(x=>s.includes(x))?'PASS':'FAIL',missing:copy.filter(x=>!s.includes(x))},
 {gate:'html-envelope',status:Buffer.from(s).equals(bytes)&&/^\s*<!doctype html>/i.test(s)&&/<html\b[^>]*>/i.test(s)&&/<title>[^<]+<\/title>/i.test(s)&&/<h1\b[^>]*>[^<]+<\/h1>/i.test(s)&&/<\/html>\s*$/i.test(s)?'PASS':'FAIL',method:'limited structural regex; not security, browser or accessibility QA'}];}
export function openProjectWorkflow({dbPath,producer,requests}){
 check(path.isAbsolute(dbPath)&&fs.existsSync(dbPath)&&fs.realpathSync(dbPath)===dbPath&&fs.lstatSync(dbPath).isFile()&&producer&&['summary','candidate','recordCheck','recordReview'].every(k=>typeof producer[k]==='function'),'invalid_workflow_config');
 const entries=intakeConfig(requests,'0'.repeat(64)).entries,plans=new Map(entries.map(e=>[e.intake.project+'/'+e.intake.task,e]));
 const db=new DatabaseSync(dbPath);db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS project_workflow (project TEXT, task TEXT, pin TEXT NOT NULL, spec TEXT NOT NULL, state TEXT NOT NULL, head TEXT NOT NULL, artifact BLOB, calls INTEGER NOT NULL, repairs INTEGER NOT NULL, seq INTEGER NOT NULL, findings TEXT NOT NULL, PRIMARY KEY(project,task)); CREATE TABLE IF NOT EXISTS project_workflow_events (project TEXT, task TEXT, seq INTEGER, stage TEXT NOT NULL, context TEXT NOT NULL, result TEXT, PRIMARY KEY(project,task,seq));`);
 const tx=f=>{db.exec('BEGIN IMMEDIATE');try{const v=f();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}};
 const get=(p,t)=>db.prepare('SELECT * FROM project_workflow WHERE project=? AND task=?').get(p,t);
 function entry(p,t){const e=plans.get(p+'/'+t);check(key(p)&&key(t)&&e,'workflow_scope_denied');return e}
 function row(p,t){const e=entry(p,t),r=get(p,t);check(r&&r.pin===e.pin&&r.spec===JSON.stringify(e.intake),'intake_binding');const s=producer.summary(p,t);check(r.head===s.head&&(!r.artifact?s.artifact===null:sha(r.artifact)===s.artifact),'workflow_evidence_drift');return {e,r,s}}
 try{tx(()=>{for(const e of entries){const {project:p,task:t}=e.intake,r=get(p,t),s=producer.summary(p,t);if(r){check(r.pin===e.pin&&r.spec===JSON.stringify(e.intake),'intake_conflict');continue}check(s.mode==='fixture'&&s.state==='AWAITING_CANDIDATE'&&s.eventCount===0,'existing_evidence_requires_explicit_import');db.prepare('INSERT INTO project_workflow VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(p,t,e.pin,JSON.stringify(e.intake),'DEVELOP',s.head,null,0,0,0,'[]')}})}catch(e){db.close();throw e}
 function status(p,t){const e=entry(p,t),r=get(p,t);check(r&&r.pin===e.pin,'intake_binding');const s=producer.summary(p,t);let state=r.state;if(state==='RESERVED'||r.head!==s.head||(!r.artifact?s.artifact!==null:sha(r.artifact)!==s.artifact))state='FROZEN';return {project:p,task:t,intakePin:e.pin,mode:'fixture',state,roleCalls:r.calls,repairs:r.repairs,maxRoleCalls:e.intake.maxRoleCalls,maxRepairs:e.intake.maxRepairs,artifact:s.artifact,evidenceState:s.state,review:s.review,gates:s.gates,actualModelCalls:0,websiteDelivered:false,deploymentAuthorized:false}}
 const stop=(p,t,state,expected)=>tx(()=>{const r=get(p,t);check(r.state===expected.state&&r.seq===expected.seq&&r.head===expected.head,'concurrent_workflow');db.prepare('UPDATE project_workflow SET state=? WHERE project=? AND task=?').run(state,p,t)});
 async function advance(p,t,adapter){const current=status(p,t);if(!['DEVELOP','REPAIR','CHECK','REVIEW'].includes(current.state))return current;const {e,r,s}=row(p,t),kind=r.state,role=kind!=='CHECK',repair=kind==='REPAIR';if(role&&r.calls>=e.intake.maxRoleCalls){stop(p,t,'BUDGET_PAUSED',r);return status(p,t)}if(repair&&r.repairs>=e.intake.maxRepairs){stop(p,t,'RCA_REQUIRED',r);return status(p,t)}
 check(!role||adapter&&adapter.mode==='fixture'&&typeof adapter[kind==='REVIEW'?'review':'develop']==='function','fixture_adapter_required');
 const ctx={project:p,task:t,intakePin:e.pin,stage:kind,seq:r.seq+1,base:s.artifact,head:s.head,findings:JSON.parse(r.findings)};
 tx(()=>{const q=get(p,t);check(q.state===kind&&q.seq===r.seq&&q.head===r.head,'concurrent_workflow');db.prepare('UPDATE project_workflow SET state=?,calls=?,repairs=?,seq=? WHERE project=? AND task=?').run('RESERVED',r.calls+Number(role),r.repairs+Number(repair),ctx.seq,p,t);db.prepare('INSERT INTO project_workflow_events VALUES(?,?,?,?,?,NULL)').run(p,t,ctx.seq,kind,JSON.stringify(ctx))});
 // Deliberately freeze on any failure after reservation; never guess whether a role or ledger write finished.
 let next,artifact=r.artifact?Buffer.from(r.artifact):null,findings=ctx.findings,result;
 try{
 if(kind==='DEVELOP'||kind==='REPAIR'){
  const v=await adapter.develop({context:structuredClone(ctx),brief:e.intake.brief,requiredCopy:[...e.intake.requiredCopy],previous:artifact?Buffer.from(artifact):null});
  check(exact(v,['contextHash','bytes'])&&v.contextHash===hash(ctx)&&Buffer.isBuffer(v.bytes)&&v.bytes.length>0&&v.bytes.length<=2000000,'invalid_fixture_developer_reply');
  const proposed=sha(v.bytes);if(proposed===s.artifact){next='RCA_REQUIRED';result={reason:'no_progress',artifact:proposed}}else{producer.candidate(p,t,{base:s.artifact,strategy:repair?'targeted-fixture-repair':'fixture-development',bytes:v.bytes});artifact=Buffer.from(v.bytes);findings=[];next='CHECK';result={artifact:proposed}}
 }else if(kind==='CHECK'){
  check(artifact&&sha(artifact)===s.artifact,'missing_candidate');const checks=verifyHtml(artifact,e.intake.requiredCopy);for(const c of checks){const b=Buffer.from(JSON.stringify({project:p,task:t,artifact:s.artifact,...c}));producer.recordCheck(p,t,{kind:'check',project:p,task:t,mode:'fixture',artifact:s.artifact,producer:'deterministic-checker',status:c.status,gate:c.gate,evidenceSha256:sha(b)},b)}findings=checks.filter(c=>c.status==='FAIL');next=findings.length?'REPAIR':'REVIEW';result={checks};
 }else{
  check(artifact&&sha(artifact)===s.artifact&&Object.values(s.gates).every(x=>x==='PASS'),'review_requires_checks');const v=await adapter.review({context:structuredClone(ctx),bytes:Buffer.from(artifact),brief:e.intake.brief,requiredCopy:[...e.intake.requiredCopy]});check(exact(v,['contextHash','artifact','verdict','reason'])&&v.contextHash===hash(ctx)&&v.artifact===s.artifact&&['ACCEPT','REVISE','PAUSE'].includes(v.verdict)&&text(v.reason,2000),'invalid_fixture_reviewer_reply');const b=Buffer.from(JSON.stringify(v));producer.recordReview(p,t,{kind:'review',project:p,task:t,mode:'fixture',artifact:s.artifact,producer:'qa-reviewer',status:v.verdict,evidenceSha256:sha(b)},b);findings=v.verdict==='REVISE'?[{gate:'review',status:'FAIL',reason:v.reason}]:[];next=v.verdict==='ACCEPT'?'FIXTURE_VERIFIED':v.verdict==='PAUSE'?'PAUSED':'REPAIR';result={verdict:v.verdict,artifact:v.artifact};
 }
 const after=producer.summary(p,t);check((artifact?sha(artifact):null)===after.artifact,'post_evidence_binding');if(next==='FIXTURE_VERIFIED')check(after.state==='FIXTURE_VERIFIED','fixture_gate_failed');tx(()=>{const q=get(p,t);check(q.state==='RESERVED'&&q.seq===ctx.seq,'reservation_lost');db.prepare('UPDATE project_workflow_events SET result=? WHERE project=? AND task=? AND seq=? AND result IS NULL').run(JSON.stringify(result),p,t,ctx.seq);db.prepare('UPDATE project_workflow SET state=?,head=?,artifact=?,findings=? WHERE project=? AND task=?').run(next,after.head,artifact,JSON.stringify(findings),p,t)});return status(p,t)
 }catch{return status(p,t)}
 }
 // A single invocation drives the bounded dependency chain; no timers or background work.
 async function run(p,t,adapter){let s=status(p,t);for(let i=0;i<24&&['DEVELOP','REPAIR','CHECK','REVIEW'].includes(s.state);i++)s=await advance(p,t,adapter);check(!['DEVELOP','REPAIR','CHECK','REVIEW'].includes(s.state),'workflow_step_limit');return s}
 return {status,advance,run,close:()=>db.close()};
}
export const contextHash=hash;
