// ASH-022 integration candidate, deliberately has no live CLI/remote entrypoint.
// Reuse existing authenticated controller/worker; never import the old live workspace as a new run.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {start} from './server.mjs';
import {createSchemaFixtureAdapter} from './structured-schema.mjs';
import {fileURLToPath} from 'node:url';
import {PRO_BRIEF,PRO_ACTIONS,PRO_MODELS,renderProfessional,validateReview} from './professional-validation-v2.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const put=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+'\n',{flag:'wx',flush:true,mode:0o600});
const sumKeys=['input','cachedInput','output','total'];
const validUsage=u=>u&&sumKeys.every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
const fixedReason=s=>typeof s==='string'&&/^[a-z0-9_]{1,100}$/.test(s)?s:'unclassified_failure';
const safeResult=(status,reason,usage=null,spec=null)=>({status,reason,usage,spec});
// Record only own direct child PID and lifecycle, never command arguments, credentials or prompts.
// A direct-child close does not attest that all Windows descendants are gone.
export function ownedCapture(dir){
 return ({command,args,cwd,env,stdin,signal,timeoutMs=60000,maxBytes=200000})=>new Promise(resolve=>{
  const id=randomUUID(),p=path.join(dir,id);let child,timer,grace,done=false,uncertain=false,why=null,out=[],err=[],bytes=0;
  const finish=r=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(grace);signal?.removeEventListener('abort',abort);try{put(p+'.end.json',{status:r.uncertain?'UNCERTAIN':child?.pid?'DIRECT_CHILD_CLOSED':'NOT_STARTED',exitCode:Number.isInteger(r.code)?r.code:null,reason:r.reason??null,endedAt:new Date().toISOString()})}catch{r={uncertain:true,reason:'process_journal_write_failed'}}resolve(r)};
  const stop=reason=>{if(done||uncertain)return;uncertain=true;why=reason;try{child?.kill()}catch{}grace=setTimeout(()=>{child?.stdout?.destroy();child?.stderr?.destroy();child?.unref();finish({uncertain:true,reason:why})},1500)};
  const abort=()=>stop('cancelled_or_lease_lost');
  try{put(p+'.start.json',{startedAt:new Date().toISOString(),ownerPid:process.pid});}catch{return resolve({uncertain:true,reason:'process_journal_write_failed'})}
  if(signal?.aborted)return finish({uncertain:false,reason:'aborted_before_spawn'});
  try{child=spawn(command,args,{cwd,env,shell:false,windowsHide:true,stdio:[stdin===undefined?'ignore':'pipe','pipe','pipe']})}catch{return finish({uncertain:false,reason:'spawn_failed'})}
  child.on('error',()=>finish({uncertain:!!child.pid,reason:'spawn_failed'}));
  child.on('close',(code,sig)=>finish(uncertain||sig?{uncertain:true,reason:why??'child_signalled'}:{code,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8'),uncertain:false}));
  const collect=(a,b)=>{bytes+=b.length;if(bytes>maxBytes){stop('output_limit');return}if(!uncertain)a.push(b)};
  child.stdout.on('data',b=>collect(out,b));child.stderr.on('data',b=>collect(err,b));
  try{if(child.pid)put(p+'.pid.json',{pid:child.pid,ownerPid:process.pid,observedAt:new Date().toISOString()});else throw Error('pid_unobserved')}catch{stop('process_ownership_unverified')}
  if(stdin!==undefined){child.stdin.on('error',()=>stop('stdin_delivery_failed'));child.stdin.end(stdin,'utf8')}
  timer=setTimeout(()=>stop('timeout'),timeoutMs);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 });
}
// No automatic retry. The role allowance is reserved on disk before each attempt,
// even if the provider refuses it. Unknown usage denies any subsequent inference.
export function guardedAdapter({dir,adapter,tokenCeiling,deadline,now=Date.now}){
 const usage={input:0,cachedInput:0,output:0,total:0,unknownReceipts:0};let attempts=0,blocked=false,busy=false;const expected=PRO_MODELS;
 if(!Number.isSafeInteger(tokenCeiling)||tokenCeiling<=0||!Number.isSafeInteger(deadline))throw Error('invalid_budget');
 return {summary:()=>({attempts,usage:{...usage},blocked,tokenCeiling,deadline}),async role(action,ctx,{signal}={}){
  if(busy||blocked||signal?.aborted||attempts>=3||action!==expected[attempts]||now()>=deadline||usage.total>=tokenCeiling)return safeResult('BLOCKED','execution_budget_or_order_denied');
  busy=true;let i=attempts+1;
  try{put(path.join(dir,`role-${i}-start.json`),{action,attempt:i,startedAt:new Date(now()).toISOString()});attempts=i;}catch{busy=false;blocked=true;return safeResult('INTERRUPTED','role_reservation_failed')}
  let r;try{r=await adapter.role(action,ctx,{signal})}catch{r=safeResult('INTERRUPTED','role_result_unknown')}
  if(!r||!['PASS','FAILED','BLOCKED','INTERRUPTED'].includes(r.status)||r.usage&&!validUsage(r.usage)||r.status==='PASS'&&!validUsage(r.usage))r=safeResult('INTERRUPTED','role_receipt_invalid');
  if(r.usage){for(const k of sumKeys)usage[k]+=r.usage[k]}else usage.unknownReceipts++;
  if(r.status!=='PASS'||usage.unknownReceipts||usage.total>=tokenCeiling||now()>=deadline)blocked=true;
  try{put(path.join(dir,`role-${i}-result.json`),{action,status:r.status,reason:fixedReason(r.reason),usage:r.usage??null})}catch{busy=false;blocked=true;return safeResult('INTERRUPTED','role_receipt_write_failed')}
  busy=false;return {...r,reason:fixedReason(r.reason)};
 }};
}
// Only a new, explicitly named test workspace can be used. Existing state and old permits are untouched.
// This module is intentionally not exposed to the previous queue or installed on the Founder machine.
export async function runIntegrated({dir,permit,fixtureTransport,now=Date.now}){
 if(!path.isAbsolute(dir)||permit?.mode!=='synthetic_fixture_only'||permit?.extraSpendMYR!==0||!fixtureTransport||typeof fixtureTransport.execute!=='function'||!Number.isSafeInteger(permit.tokenCeiling)||permit.tokenCeiling<=0)throw Error('live_dispatch_not_enabled');
 fs.mkdirSync(dir,{mode:0o700}); // exclusive creation; restart cannot reset this run
 const journal=path.join(dir,'execution');fs.mkdirSync(journal,{mode:0o700});
 const deadline=now()+700000;put(path.join(journal,'permit.json'),{scope:'synthetic_fixture_only',maxRoleAttempts:3,tokenCeiling:permit.tokenCeiling,deadline,extraSpendMYR:0});
 // Real adapter, strict v2 output contract, injected fixture transport instead of live Codex.
 const adapter=createSchemaFixtureAdapter({root:path.dirname(fileURLToPath(import.meta.url)),execute:fixtureTransport.execute});
 const guard=guardedAdapter({dir:journal,adapter,tokenCeiling:permit.tokenCeiling,deadline,now});let app,project,jobs=[],status='INTERRUPTED',reason='workflow_not_reconciled',artifact=null,review=null;
 try{app=await start({dir:path.join(dir,'controller'),auto:false,professionalEnabled:true,codexAdapter:guard});const api=(p,b)=>app.api(b===undefined?'GET':'POST',p,b);let r=await api('projects',{name:'Tidy Studio',brief:PRO_BRIEF});if(r.status!==200)throw Error('create_failed');project=r.data.id;const route='projects/'+project;if((await api(route+'/approve',{revision:1})).status!==200||(await api(route+'/professional-workflow',{revision:1})).status!==200)throw Error('queue_failed');
  // Exactly five possible controller steps; no retry loop on no progress.
  for(let i=0;i<PRO_ACTIONS.length;i++){
   if(now()>=deadline){status='BLOCKED';reason='execution_deadline';break}
   await app.run();r=await api(route);if(r.status!==200||r.data.jobs.length!==5)throw Error('status_failed');jobs=r.data.jobs;
   const failed=jobs.find(j=>j.status==='failed'||j.status==='cancelled');if(failed){status=failed.report?.status==='BLOCKED'?'BLOCKED':'FAILED';reason=fixedReason(failed.report?.reason??'deterministic_check_failed');review=failed.action==='pro_review'?failed.report?.spec??null:null;break}
   if(jobs[i]?.status!=='succeeded'){status='INTERRUPTED';reason='step_not_reconciled';break}
   if(i===4){const get=a=>jobs.find(j=>j.action===a)?.report?.spec;const bytes=Buffer.from(renderProfessional(get('pro_design'),get('pro_develop')));const file=path.join(dir,'controller','runner','professional-sites',project+'-r1','index.html');if(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink()||!fs.readFileSync(file).equals(bytes))throw Error('artifact_integrity_failed');review=validateReview(get('pro_review'),sha(bytes));if(review.verdict!=='PASS')throw Error('review_not_passed');fs.writeFileSync(path.join(dir,'fixture-preview.html'),bytes,{flag:'wx',flush:true,mode:0o600});artifact={file:'fixture-preview.html',sha256:sha(bytes)};status='PASS';reason='fixture_source_qa_passed';}
  }
 }catch{status='INTERRUPTED';reason='workflow_not_reconciled';artifact=null}finally{try{await app?.close()}catch{status='INTERRUPTED';reason='controller_close_uncertain';artifact=null}}
 const result={status,reason,mode:'synthetic_fixture_only',jobs:jobs.map(j=>({action:j.action,status:j.status,attempt:j.attempt,reason:j.report?.reason??null})),budget:guard.summary(),review,artifact,visualAcceptance:'pending',actualModelCalls:0,extraSpendAuthorizedMYR:0,actualCharges:null};put(path.join(dir,'integration-result.json'),result);return result;
}
// Remote mapping for a future versioned queue; known rejections must not stop the listener.
export function classifyExecution(r){if(r?.status==='PASS')throw Error('fixture_pass_not_remote_evidence');if(r?.status==='FAILED'||r?.status==='BLOCKED')return {status:'FAIL',details:{reason:'live_workflow_unverified'}};return {status:'INTERRUPTED',details:{reason:'live_process_uncertain'}};}
