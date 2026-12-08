// Fixed one-job remote continuation transport. No arbitrary commands or updates.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
export const OWNER='aisoftwarehouse88', OWNER_ID=365581785, REPO=OWNER+'/ai-software-house';
export const TITLE='ASH-022 — Bounded live website continuation', TARGET='ash-local-live-v3';
const JOB='ASH_REMOTE_JOB_V3\n', RESULT='ASH_REMOTE_RESULT_V3\n';
const actions=['professional_resume'];
const JOB_ID='ash-r-live-continuation-001';
const PRIOR={input:42473,cachedInput:27904,output:1197,total:43670,unknownReceipts:1};
const own=u=>u?.login===OWNER&&u?.id===OWNER_ID;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const idOK=x=>x===JOB_ID;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function parseQueue(comments,release,now=Date.now()){
 if(!hex(release)||!Array.isArray(comments)||comments.length>100)throw Error('queue_limit');
 const jobs=[],results=new Map(),ids=new Set();
 for(const c of comments){if(!own(c.user)||typeof c.body!=='string')continue;
  const isJob=c.body.startsWith(JOB),isResult=c.body.startsWith(RESULT);if(!isJob&&!isResult)continue;
  if(c.body.length>24000||c.created_at!==c.updated_at||!Number.isSafeInteger(c.id)||c.id<=0)throw Error('invalid_comment');
  let x;try{x=JSON.parse(c.body.slice((isJob?JOB:RESULT).length))}catch{throw Error('invalid_json')}
  if(isJob){if(!exact(x,['schema','id','action','target','release','ttl_seconds'])||x.schema!==3||!idOK(x.id)||!actions.includes(x.action)||x.target!==TARGET||x.release!==release||!Number.isInteger(x.ttl_seconds)||x.ttl_seconds<60||x.ttl_seconds>86400||ids.has(x.id))throw Error('invalid_job');
   ids.add(x.id);const at=Date.parse(c.created_at);if(!Number.isFinite(at)||at>now+60000)throw Error('invalid_time');const normalized={schema:3,id:x.id,action:x.action,target:x.target,release:x.release,ttl_seconds:x.ttl_seconds,comment_id:c.id};jobs.push({...normalized,fingerprint:hash(normalized),expired:now>=at+x.ttl_seconds*1000});
  }else{if(!validResult(x)||x.release!==release)throw Error('invalid_result');if(results.has(x.id)&&JSON.stringify(results.get(x.id))!==JSON.stringify(x))throw Error('conflicting_results');results.set(x.id,x)}
 }
 if(jobs.length>1)throw Error('job_limit');for(const [id,r] of results){const j=jobs.find(x=>x.id===id);if(!j||r.fingerprint!==j.fingerprint||r.action!==j.action)throw Error('result_conflict')}
 return {jobs,results};
}
export function validResult(r){return exact(r,['schema','id','action','release','fingerprint','status','details'])&&r.schema===3&&idOK(r.id)&&actions.includes(r.action)&&hex(r.release)&&hex(r.fingerprint)&&['PASS','FAIL','INTERRUPTED'].includes(r.status)&&validDetails(r.action,r.status,r.details)}
const reasonOK=x=>typeof x==='string'&&/^[a-z0-9_]{1,100}$/.test(x);
const usageKeys=['input','cachedInput','output','total'];
const usageOK=u=>exact(u,usageKeys)&&usageKeys.every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
function validDetails(a,s,d){
 if(s==='INTERRUPTED'&&exact(d,['reason']))return ['previous_start_without_result','execution_unreconciled'].includes(d.reason);
 if(!exact(d,['reason','attempts','usage','artifactSha256','previewBase64'])||!reasonOK(d.reason)||!Array.isArray(d.attempts)||d.attempts.length>2||!exact(d.usage,[...usageKeys,'unknownReceipts']))return false;
 const total={...PRIOR};
 for(let i=0;i<d.attempts.length;i++){const x=d.attempts[i];if(!exact(x,['action','status','reason','usage'])||x.action!==['pro_develop','pro_review'][i]||!['PASS','FAILED','BLOCKED','INTERRUPTED'].includes(x.status)||!reasonOK(x.reason)||x.usage!==null&&!usageOK(x.usage)||x.status==='PASS'&&!x.usage||i>0&&d.attempts[i-1].status!=='PASS')return false;if(x.usage){for(const k of usageKeys)total[k]+=x.usage[k]}else total.unknownReceipts++;}
 if(Object.keys(total).some(k=>!Number.isSafeInteger(total[k])||d.usage[k]!==total[k]))return false;
 if(s!=='PASS')return d.artifactSha256===null&&d.previewBase64===null&&(s!=='FAIL'||d.attempts.every(x=>x.status!=='INTERRUPTED'));
 if(d.reason!=='source_qa_passed'||d.attempts.length!==2||d.attempts.some(x=>x.status!=='PASS')||d.usage.unknownReceipts!==1||d.usage.total-PRIOR.total>60000||!hex(d.artifactSha256)||typeof d.previewBase64!=='string'||d.previewBase64.length>16000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(d.previewBase64))return false;
 const b=Buffer.from(d.previewBase64,'base64');return b.length>0&&b.length<=12000&&b.toString('base64')===d.previewBase64&&createHash('sha256').update(b).digest('hex')===d.artifactSha256;
}
export function openJournal(dir){fs.mkdirSync(dir,{recursive:true,mode:0o700});const lock=path.join(dir,'runner.lock');fs.mkdirSync(lock);let db;try{db=new DatabaseSync(path.join(dir,'journal.sqlite'));db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, result TEXT);');}catch(e){db?.close();fs.rmdirSync(lock);throw e}return {get:id=>db.prepare('SELECT fingerprint,result FROM jobs WHERE id=?').get(id),begin:j=>db.prepare('INSERT INTO jobs(id,fingerprint) VALUES(?,?)').run(j.id,j.fingerprint),finish:r=>{if(!validResult(r))throw Error('invalid_local_result');const x=db.prepare('UPDATE jobs SET result=? WHERE id=? AND fingerprint=? AND result IS NULL').run(JSON.stringify(r),r.id,r.fingerprint);if(x.changes!==1)throw Error('journal_conflict')},close(){db.close();fs.rmdirSync(lock)}}}
export async function poll(api,journal,release,execute,now=Date.now()){
 const q=await api.queue();if(q.closed)return {stop:true,completed:0};const {jobs,results}=parseQueue(q.comments,release,now);let completed=0;
 for(const j of jobs){const row=journal.get(j.id),remote=results.get(j.id);if(row&&row.fingerprint!==j.fingerprint)throw Error('journal_conflict');if(remote){if(row&&(!row.result||JSON.stringify(JSON.parse(row.result))!==JSON.stringify(remote)))throw Error('remote_journal_conflict');if(remote.status==='INTERRUPTED')return {stop:true,completed};continue}if(!row&&j.expired)continue;
  let r=row?.result?JSON.parse(row.result):null;if(!r){let status='INTERRUPTED',details={reason:'previous_start_without_result'};if(!row){journal.begin(j);try{const v=await execute(j.action);if(!['PASS','FAIL','INTERRUPTED'].includes(v?.status))throw Error('invalid_execution');status=v.status;details=v.details;if(!validDetails(j.action,status,details))throw Error('invalid_details')}catch{status='INTERRUPTED';details={reason:'execution_unreconciled'}}}r={schema:3,id:j.id,action:j.action,release:j.release,fingerprint:j.fingerprint,status,details};journal.finish(r)}
  await api.publish(r);completed++;if(r.status==='INTERRUPTED')return {stop:true,completed};break; // One action each poll; never automatically rerun a started action.
 }return {stop:false,completed};
}
export function githubAPI(token,issue,fetcher=fetch){if(typeof token!=='string'||!token.startsWith('github_pat_')||issue!==4)throw Error('invalid_local_config');const base='/repos/'+REPO,ep=base+'/issues/'+issue;
 async function request(method,route,body){const r=await fetcher('https://api.github.com'+route,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ASH-Remote-Runner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('github_http_'+r.status);const t=await r.text();if(t.length>1000000)throw Error('response_limit');return JSON.parse(t)}
 return {async verify(){if(!own(await request('GET','/user')))throw Error('wrong_account');const r=await request('GET',base);if(!r.private||r.full_name!==REPO||!own(r.owner))throw Error('wrong_repository')},async queue(){const i=await request('GET',ep);if(i.number!==issue||i.title!==TITLE||!own(i.user)||i.pull_request)throw Error('wrong_queue');if(i.state!=='open')return {closed:true};if(!Number.isInteger(i.comments)||i.comments>100)throw Error('queue_limit');const comments=await request('GET',ep+'/comments?per_page=100');if(!Array.isArray(comments)||comments.length!==i.comments)throw Error('queue_changed');return {closed:false,comments}},async publish(r){if(!validResult(r))throw Error('invalid_local_result');await request('POST',ep+'/comments',{body:RESULT+JSON.stringify(r)})}};
}
export async function listen({api,journal,release,execute,signal,interval=15000}){if(interval<1000)throw Error('invalid_interval');let failures=0;while(!signal?.aborted){try{const x=await poll(api,journal,release,execute);failures=0;if(x.stop)return}catch(e){if(!(/^(github_http_5\d\d|queue_changed)$/.test(e.message)||e.name==='TimeoutError'||e instanceof TypeError)||++failures>=3)throw e}try{await sleep(interval,null,{signal})}catch(e){if(!signal?.aborted)throw e}}}
