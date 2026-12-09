// Fixed deterministic bridge, no arbitrary remote commands or live dispatch.
import fs from 'node:fs';import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {validRequest,validPublicJob,digest,exact,key} from './management-interface.mjs';
export const OWNER='aisoftwarehouse88',OWNER_ID=365581785,REPO=OWNER+'/ai-software-house',TITLE='ASH-022 — Unified deterministic management bridge';
export const JOB_PREFIX='ASH_UNIFIED_JOB_V1\n',RESULT_PREFIX='ASH_UNIFIED_RESULT_V1\n';
const own=x=>x?.login===OWNER&&x?.id===OWNER_ID;
const assert=(x,m)=>{if(!x)throw Error(m)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function parseQueue(comments,{target,permits,now=Date.now()}){
 assert(key(target)&&Array.isArray(permits)&&permits.length<=40&&permits.every(validRequest)&&new Set(permits.map(x=>x.id)).size===permits.length,'invalid_bridge_scope');
 assert(Array.isArray(comments)&&comments.length<=100,'queue_limit');const jobs=new Map(),results=new Map(),ids=new Set();
 for(const c of comments){if(!own(c.user)||typeof c.body!=='string')continue;const job=c.body.startsWith(JOB_PREFIX),result=c.body.startsWith(RESULT_PREFIX);if(!job&&!result)continue;
  assert(c.body.length<=20000&&Number.isSafeInteger(c.id)&&c.id>0&&!ids.has(c.id)&&c.created_at===c.updated_at,'invalid_comment');ids.add(c.id);let x;try{x=JSON.parse(c.body.slice((job?JOB_PREFIX:RESULT_PREFIX).length))}catch{throw Error('invalid_queue_json')}
  if(job){assert(exact(x,['schema','target','request','ttlSeconds'])&&x.schema===1&&x.target===target&&validRequest(x.request)&&Number.isInteger(x.ttlSeconds)&&x.ttlSeconds>=60&&x.ttlSeconds<=86400,'invalid_remote_job');const p=permits.find(p=>p.id===x.request.id);assert(p&&['id','project','action','release'].every(k=>p[k]===x.request[k])&&!jobs.has(x.request.id),'remote_scope_denied');const at=Date.parse(c.created_at);assert(Number.isFinite(at)&&at<=now+60000,'invalid_remote_time');const request={id:p.id,project:p.project,action:p.action,release:p.release};const fingerprint=digest({schema:1,target,request,ttlSeconds:x.ttlSeconds,commentId:c.id,createdAt:c.created_at});jobs.set(p.id,{request,fingerprint,expired:now>=at+x.ttlSeconds*1000});
  }else{assert(exact(x,['schema','target','fingerprint','job'])&&x.schema===1&&x.target===target&&typeof x.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(x.fingerprint)&&key(x.job?.id),'invalid_remote_result');assert(!results.has(x.job.id)||same(results.get(x.job.id),x),'conflicting_remote_results');results.set(x.job.id,x)}
 }
 for(const [id,r] of results){const j=jobs.get(id);assert(j&&r.fingerprint===j.fingerprint&&validPublicJob(r.job,j.request)&&r.job.state==='PASS','remote_result_binding')}
 return {jobs:[...jobs.values()],results};
}
// Transport envelope ledger only; the authoritative job and receipt remain in release-control.sqlite.
export function openBridgeJournal(root){assert(path.isAbsolute(root),'absolute_bridge_root');fs.mkdirSync(root,{recursive:true,mode:0o700});assert(fs.realpathSync(root)===root&&!fs.lstatSync(root).isSymbolicLink(),'unsafe_bridge_root');const file=path.join(root,'bridge-envelopes.sqlite');if(fs.existsSync(file))assert(fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink(),'unsafe_bridge_journal');const db=new DatabaseSync(file);try{db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS envelopes(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL)')}catch(e){db.close();throw e}return {bind(j){db.exec('BEGIN IMMEDIATE');try{const row=db.prepare('SELECT fingerprint FROM envelopes WHERE id=?').get(j.request.id);if(row)assert(row.fingerprint===j.fingerprint,'remote_envelope_conflict');else db.prepare('INSERT INTO envelopes VALUES(?,?)').run(j.request.id,j.fingerprint);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}},get:id=>db.prepare('SELECT fingerprint FROM envelopes WHERE id=?').get(id),close:()=>db.close()}}
export async function pollBridge({transport,journal,client,target,permits,now=Date.now()}){
 await transport.verify();const q=await transport.queue();if(q.closed)return {status:'CLOSED'};const {jobs,results}=parseQueue(q.comments,{target,permits,now});
 for(const j of jobs){const id=j.request.id,remote=results.get(id),existing=journal.get(id);if(existing)assert(existing.fingerprint===j.fingerprint,'remote_envelope_conflict');
  let local=await client('status',j.request);
  if(remote){assert(existing&&local?.state==='PASS'&&same(remote,{schema:1,target,fingerprint:j.fingerprint,job:local}),'remote_local_receipt_conflict');continue}
  // Never attach a remote envelope to an existing locally-created job. A prior envelope is needed for replay.
  if(local&&!existing)throw Error('remote_job_identity_conflict');
  if(!existing&&j.expired)continue;
  if(local?.state==='RUNNING'||local?.state==='INTERRUPTED')return {status:'RECONCILIATION_REQUIRED',id};
  if(local?.state!=='PASS'&&j.expired)continue;
  journal.bind(j);if(!local)local=await client('create',j.request);
  if(local.state==='QUEUED')local=await client('run',j.request);
  assert(local.state==='PASS'&&validPublicJob(local,j.request),'remote_job_unverified');
  // Failed publish is replayable from local PASS without re-execution, including after TTL expires.
  const result={schema:1,target,fingerprint:j.fingerprint,job:local};await transport.publish(result);return {status:'PUBLISHED',id};
 }
 return {status:'IDLE'};
}
// Explicit future queue only; old incident issues never reused. No connection or issue created by importing this module.
export function createGitHubQueue({token,issue,fetcher=fetch}){
 assert(typeof token==='string'&&token.startsWith('github_pat_')&&Number.isSafeInteger(issue)&&issue>5,'invalid_github_config');const base='/repos/'+REPO,ep=base+'/issues/'+issue;
 async function request(method,route,body){const r=await fetcher('https://api.github.com'+route,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ASH-Unified-Bridge','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});assert(r.ok,'github_request_failed');const t=await r.text();assert(t.length<=2500000,'github_response_limit');return JSON.parse(t)}
 return {async verify(){assert(own(await request('GET','/user')),'wrong_account');const r=await request('GET',base);assert(r.private===true&&r.full_name===REPO&&own(r.owner),'wrong_repository')},async queue(){const i=await request('GET',ep);assert(i.number===issue&&i.title===TITLE&&own(i.user)&&!i.pull_request,'wrong_queue');if(i.state!=='open')return {closed:true};assert(Number.isInteger(i.comments)&&i.comments>=0&&i.comments<=100,'queue_limit');const comments=await request('GET',ep+'/comments?per_page=100');assert(Array.isArray(comments)&&comments.length===i.comments,'queue_changed');return {closed:false,comments}},async publish(r){assert(exact(r,['schema','target','fingerprint','job'])&&r.schema===1&&key(r.target)&&/^[a-f0-9]{64}$/.test(r.fingerprint)&&r.job?.state==='PASS'&&validPublicJob(r.job,{id:r.job.id,project:r.job.project,action:r.job.action,release:r.job.release}),'invalid_publication');await request('POST',ep+'/comments',{body:RESULT_PREFIX+JSON.stringify(r)})}};
}
