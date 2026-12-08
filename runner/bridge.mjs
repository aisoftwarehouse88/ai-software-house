import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const owner='aisoftwarehouse88', ownerId=365581785;
const repo=owner+'/ai-software-house', issue=1;
const endpoint='/repos/'+repo+'/issues/'+issue;
const title='ASH-022 Phase A — Local Runner POC queue';
const target='ash-local-poc-v1', actions=['health_check','native_selftest'];
const isOwner=u=>u?.login===owner&&u?.id===ownerId;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const jobPrefix='ASH_JOB_V1\n', resultPrefix='ASH_RESULT_V1\n';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const idOK=id=>typeof id==='string'&&/^ash022-[a-z0-9-]{1,40}$/.test(id);
export function parseQueue(comments,now){
 if(!Array.isArray(comments)||comments.length>100)throw Error('queue_limit');
 const jobs=[],results=new Map(),ids=new Set();
 for(const c of comments){
  if(!isOwner(c.user)||typeof c.body!=='string')continue;
  if(c.body.startsWith(jobPrefix)){
   if(c.body.length>1024||c.created_at!==c.updated_at)throw Error('job_edited_or_oversized');
   let j;try{j=JSON.parse(c.body.slice(jobPrefix.length));}catch{throw Error('invalid_job_json');}
   if(!exact(j,['schema','id','action','target','ttl_seconds'])||j.schema!==1||!idOK(j.id)||!actions.includes(j.action)||j.target!==target||!Number.isInteger(j.ttl_seconds)||j.ttl_seconds<60||j.ttl_seconds>86400)throw Error('invalid_job');
   if(ids.has(j.id))throw Error('duplicate_job');ids.add(j.id);
   const created=Date.parse(c.created_at);if(!Number.isFinite(created)||created>now+300000)throw Error('invalid_job_time');
   const normalized={schema:1,id:j.id,action:j.action,target:j.target,ttl_seconds:j.ttl_seconds,comment_id:c.id};
   if(!Number.isSafeInteger(c.id)||c.id<=0)throw Error('invalid_comment_id');
   jobs.push({...normalized,fingerprint:hash(normalized),expired:now>created+j.ttl_seconds*1000});
  }else if(c.body.startsWith(resultPrefix)){
   if(c.body.length>2048||c.created_at!==c.updated_at)throw Error('invalid_result_comment');
   let r;try{r=JSON.parse(c.body.slice(resultPrefix.length));}catch{throw Error('invalid_result_json');}
   if(!exact(r,['schema','id','fingerprint','action','status','details'])||r.schema!==1||!idOK(r.id)||!/^[a-f0-9]{64}$/.test(r.fingerprint)||!actions.includes(r.action)||!['PASS','FAIL','INTERRUPTED'].includes(r.status))throw Error('invalid_result');
   if(results.has(r.id)&&JSON.stringify(results.get(r.id))!==JSON.stringify(r))throw Error('conflicting_results');
   results.set(r.id,r);
  }
 }
 if(jobs.length>5)throw Error('job_limit');
 for(const j of jobs){const r=results.get(j.id);if(r&&(r.fingerprint!==j.fingerprint||r.action!==j.action))throw Error('result_conflict');}
 return {jobs,results};
}
export async function runAction(action){
 if(action==='health_check')return {runner:'ASH-022 Phase A v1',node_major:Number(process.versions.node.split('.')[0]),platform:process.platform};
 if(action==='native_selftest'){
  const {selfTest}=await import('../reporting/native-core.mjs');
  const tests=selfTest();if(!Array.isArray(tests)||tests.length!==21)throw Error('native_test_count');
  return {tests_passed:tests.length,tests_expected:21,real_session_logs_read:false};
 }
 throw Error('action_denied');
}
export async function pollOnce(api,state,execute=runAction,now=Date.now()){
 const q=await api.queue();if(q.closed)return {stop:true,completed:0};
 const {jobs,results}=parseQueue(q.comments,now);let completed=0;
 for(const j of jobs){
  const prior=state.result(j.id),started=state.started(j.id),remote=results.get(j.id);
  if(started&&started.fingerprint!==j.fingerprint||prior&&prior.fingerprint!==j.fingerprint)throw Error('journal_conflict');
  if(remote){if(prior&&JSON.stringify(remote)!==JSON.stringify(prior))throw Error('remote_journal_conflict');continue;}
  if(!started&&j.expired)continue;
  let r=prior;
  if(!r){
   let status='INTERRUPTED',details={reason:'previous_start_without_result'};
   if(!started){state.start(j);try{details=await execute(j.action);status='PASS';}catch{status='FAIL';details={reason:'fixed_action_failed'};}}
   r={schema:1,id:j.id,fingerprint:j.fingerprint,action:j.action,status,details};state.save(r);
  }
  await api.publish(r);completed++;
 }
 return {stop:false,completed};
}
export function diskState(dir){
 fs.mkdirSync(dir,{recursive:true});
 const file=(id,kind)=>{if(!idOK(id))throw Error('invalid_id');return path.join(dir,id+'.'+kind+'.json');};
 const read=(id,kind)=>{const p=file(id,kind);return fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):null;};
 const write=(id,kind,data)=>fs.writeFileSync(file(id,kind),JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
 return {started:id=>read(id,'started'),result:id=>read(id,'result'),start:j=>write(j.id,'started',{fingerprint:j.fingerprint}),save:r=>write(r.id,'result',r)};
}
export function githubAPI(token,fetcher=fetch){
 if(typeof token!=='string'||!token.startsWith('github_pat_'))throw Error('fine_grained_token_required');
 async function request(method,route,body){
  const response=await fetcher('https://api.github.com'+route,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ASH-022-Runner','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw Error('github_http_'+response.status);
  const raw=await response.text();if(raw.length>2000000)throw Error('response_limit');return JSON.parse(raw);
 }
 return {async verify(){const u=await request('GET','/user');if(!isOwner(u))throw Error('wrong_github_account');const r=await request('GET','/repos/'+repo);if(!r.private||r.full_name!==repo||!isOwner(r.owner))throw Error('wrong_repository');},async queue(){const i=await request('GET',endpoint);if(i.number!==issue||i.title!==title||!isOwner(i.user)||i.pull_request)throw Error('wrong_queue');if(i.state!=='open')return {closed:true};if(!Number.isInteger(i.comments)||i.comments>100)throw Error('queue_limit');const comments=await request('GET',endpoint+'/comments?per_page=100');return {closed:false,comments};},async publish(r){await request('POST',endpoint+'/comments',{body:resultPrefix+JSON.stringify(r)});}};
}
async function main(){
 const token=process.env.ASH_BRIDGE_TOKEN;delete process.env.ASH_BRIDGE_TOKEN;
 const api=githubAPI(token);await api.verify();
 const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'.local');fs.mkdirSync(dir,{recursive:true});
 const lock=path.join(dir,'runner.lock');fs.mkdirSync(lock);
 let stop=false,failures=0;const onStop=()=>{stop=true;};process.on('SIGINT',onStop);
 try{
  const state=diskState(dir),watch=process.argv.includes('--watch'),deadline=Date.now()+600000;
  console.log('ASH-022 runner connected; fixed actions only. Ctrl+C stops polling.');
  do{
   try{const r=await pollOnce(api,state);failures=0;console.log('Poll: completed='+r.completed+'; closed='+r.stop);if(r.stop)break;}
   catch(e){if(!watch||!(e?.name==='TimeoutError'||e?.name==='AbortError'||e instanceof TypeError||/^github_http_5[0-9]{2}$/.test(String(e?.message)))||++failures>=3)throw e;console.log('Temporary connection failure; retrying with saved journal.');}
   if(stop||!watch||Date.now()>=deadline)break;await sleep(15000);
  }while(!stop&&Date.now()<deadline);
 }finally{process.off('SIGINT',onStop);fs.rmdirSync(lock);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{const m=String(e?.message||'');console.error('ASH runner stopped: '+(/^[a-z0-9_]+$/.test(m)?m:'local_or_network_error'));process.exitCode=1;});
