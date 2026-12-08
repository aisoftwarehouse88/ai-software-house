import http from 'node:http';
import {randomUUID, timingSafeEqual,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {SITE_BRIEF,validateSite} from './site-spec.mjs';
import {PRO_BRIEF,PRO_ACTIONS,PRO_MODELS,validateRole} from './professional.mjs';
const modelAction=a=>['codex_probe','codex_site',...PRO_MODELS].includes(a);

// ASH-022 B2: local SQLite checkpoint, one controller per database. No network exposure or AI.
class Fault extends Error { constructor(status,code){super(code);this.status=status;} }
const fail=(s,c)=>{throw new Fault(s,c)};
const shape=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join('|')!==keys.slice().sort().join('|'))fail(400,'invalid_schema');};
const bounded=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
const eq=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);};
const validToken=t=>typeof t==='string'&&/^[a-zA-Z0-9_-]{32,128}$/.test(t);
export function createControl({founderToken,runnerToken,now=Date.now,leaseMs=30000,runnerId='local-poc',dbPath,codexEnabled=false,siteEnabled=false,professionalEnabled=false}={}){
 if(!validToken(founderToken)||!validToken(runnerToken)||eq(founderToken,runnerToken))throw Error('separate_test_credentials_required');
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>60000)throw Error('invalid_lease');
 if(typeof dbPath!=='string'||!path.isAbsolute(dbPath)||dbPath===':memory:')throw Error('absolute_database_path_required');
 const lock=dbPath+'.controller-lock';fs.mkdirSync(lock,{mode:0o700});
 let db;let closed=false;
 try{db=new DatabaseSync(dbPath);if(process.platform!=='win32')fs.chmodSync(dbPath,0o600);db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS control_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL)');}catch(e){try{db?.close()}finally{fs.rmdirSync(lock)}throw e;}
 let projects=new Map(),jobs=new Map(),events=[],receipts=new Map(),lastHeartbeat=null,recoveryRequired=null;
 const snapshot=()=>JSON.stringify({schema:1,projects:[...projects],jobs:[...jobs],events,receipts:[...receipts],lastHeartbeat,recoveryRequired});
 function load(){const row=db.prepare('SELECT payload FROM control_state WHERE id=1').get();if(!row)return;const s=JSON.parse(row.payload);if(s.schema!==1||!Array.isArray(s.projects)||!Array.isArray(s.jobs)||!Array.isArray(s.events)||!Array.isArray(s.receipts))throw Error('invalid_state');projects=new Map(s.projects);jobs=new Map(s.jobs);events=s.events;receipts=new Map(s.receipts);lastHeartbeat=s.lastHeartbeat;recoveryRequired=s.recoveryRequired;}
 function persist(){db.prepare('INSERT INTO control_state(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(snapshot());}
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{load();const out=fn();persist();db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');load();throw e;}}
 const digest=x=>createHash('sha256').update(String(x)).digest('hex');
 const event=(p,j,type)=>{if(events.length>=10000)throw Error('event_capacity');events.push({seq:events.length+1,at:now(),projectId:p.id,jobId:j?.id??null,type,attempt:j?.attempt??null});};
 const project=id=>{let p=projects.get(id);if(!p)fail(404,'project_not_found');return p;};
 const job=(p,id)=>{let j=jobs.get(id);if(!j||j.projectId!==p.id)fail(404,'job_not_found');return j;};
 const publicJob=j=>{const {leaseId,...safe}=j;return structuredClone(safe);};
 const projectView=p=>structuredClone({...p,jobs:[...jobs.values()].filter(j=>j.projectId===p.id).map(publicJob)});
 function expire(){for(const j of jobs.values())if(['running','cancel_requested'].includes(j.status)&&now()>=j.leaseUntil){j.status='interrupted';recoveryRequired={projectId:j.projectId,jobId:j.id,attempt:j.attempt};j.leaseId=null;j.leaseUntil=null;event(project(j.projectId),j,'lease_expired');}}
 function current(j,p){return p.approvedRevision===p.revision&&j.revision===p.revision;}
 function active(j){return ['running','cancel_requested'].includes(j.status);}
 function lease(j,b){if(!active(j)||j.leaseId!==b.leaseId||j.attempt!==b.attempt)fail(409,'stale_lease');}
 function proContext(j){const x=[...jobs.values()].filter(a=>a.projectId===j.projectId&&a.revision===j.revision&&a.workflow==='professional-v1');const get=a=>x.find(y=>y.action===a&&y.status==='succeeded')?.report?.spec;return {design:get('pro_design'),page:get('pro_develop')};}
 function route(role,method,url,b){
  const parts=url.split('/').filter(Boolean); const [v,resource,id,sub,jid]=parts;
  if(v!=='v1'||parts.length>5)fail(404,'not_found');
  if(role==='runner'){
   if(method!=='POST'||resource!=='runner'||parts.length!==3)fail(403,'runner_scope_denied');
   if(id==='claim'){
    shape(b,[]);lastHeartbeat=now();if(recoveryRequired||[...jobs.values()].some(active))return {job:null};
    const j=[...jobs.values()].find(j=>j.status==='queued'&&(!modelAction(j.action)||(j.action==='codex_probe'?codexEnabled:j.action==='codex_site'?siteEnabled:professionalEnabled))&&current(j,project(j.projectId))&&j.dependencies.every(d=>job(project(j.projectId),d).status==='succeeded'));
    if(!j)return {job:null};j.status='running';j.attempt++;j.leaseId=randomUUID();j.leaseUntil=now()+leaseMs;event(project(j.projectId),j,'claimed');return {job:{id:j.id,projectId:j.projectId,action:j.action,revision:j.revision,attempt:j.attempt,leaseId:j.leaseId,leaseUntil:j.leaseUntil,...(['site_render','site_qa'].includes(j.action)?{siteSpec:structuredClone(jobs.get(j.siteSource).report.spec)}:{}),...(PRO_ACTIONS.includes(j.action)?{proContext:structuredClone(proContext(j))}:{})}};
   }
   if(id==='heartbeat'||id==='result'){
    if(!b||typeof b!=='object')fail(400,'invalid_schema');const p=project(b.projectId),j=job(p,b.jobId);const codexResult=id==='result'&&modelAction(j.action);shape(b,id==='heartbeat'?['projectId','jobId','leaseId','attempt']:['projectId','jobId','leaseId','attempt','outcome',...(codexResult?['report']:[])]);
    if(codexResult){shape(b.report,['status','reason','usage',...((j.action==='codex_site'||PRO_MODELS.includes(j.action))?['spec']:[])]);if(!['PASS','FAILED','BLOCKED'].includes(b.report.status)||!bounded(b.report.reason,100)||b.outcome!==(b.report.status==='PASS'?'PASS':'FAIL'))fail(400,'invalid_report');const u=b.report.usage;if(u!==null){shape(u,['input','cachedInput','output','total']);if(!Object.values(u).every(v=>Number.isSafeInteger(v)&&v>=0)||u.cachedInput>u.input||u.total!==u.input+u.output)fail(400,'invalid_usage');}if(b.report.status==='PASS'&&!u)fail(400,'usage_required');if(j.action==='codex_site'){if(b.report.status==='PASS'){try{validateSite(b.report.spec)}catch{fail(400,'invalid_site_spec')}}else if(b.report.spec!==null)fail(400,'invalid_site_spec');}if(PRO_MODELS.includes(j.action)){if(b.report.status==='PASS'||(j.action==='pro_review'&&b.report.spec!==null)){try{const x=validateRole(j.action,b.report.spec,proContext(j));if(j.action==='pro_review'&&((x.verdict==='PASS')!==(b.report.status==='PASS')))throw Error('review_verdict');if(!b.report.usage)throw Error('usage_required')}catch{fail(400,'invalid_role_spec')}}else if(b.report.spec!==null)fail(400,'invalid_role_spec');}}
    if(id==='result'){
     const receipt=receipts.get(j.id+':'+b.attempt);
     if(receipt){if(j.attempt!==b.attempt||receipt.leaseHash!==digest(b.leaseId)||receipt.outcome!==b.outcome||(codexResult&&JSON.stringify(receipt.result.report)!==JSON.stringify(b.report)))fail(409,'result_conflict');return structuredClone(receipt.result);}
    }
    lease(j,b);lastHeartbeat=now();
    if(id==='heartbeat'){if(j.status==='running')j.leaseUntil=now()+leaseMs;return {cancel:j.status==='cancel_requested',leaseUntil:j.leaseUntil};}
    if(!['PASS','FAIL','CANCELLED'].includes(b.outcome))fail(400,'invalid_outcome');
    if(j.status==='cancel_requested'&&b.outcome!=='CANCELLED')fail(409,'cancellation_pending');
    if(j.status==='running'&&b.outcome==='CANCELLED')fail(409,'cancellation_not_requested');
    if(codexResult)j.report=structuredClone(b.report);j.status=b.outcome==='PASS'?'succeeded':b.outcome==='FAIL'?'failed':'cancelled';j.leaseId=null;j.leaseUntil=null;event(p,j,'result_'+j.status);const result=publicJob(j);receipts.set(j.id+':'+j.attempt,{leaseHash:digest(b.leaseId),outcome:b.outcome,result});return result;
   }
   fail(404,'not_found');
  }
  if(resource==='runner'&&id==='status'&&method==='GET'&&parts.length===3)return {runnerId,availability:lastHeartbeat===null||now()-lastHeartbeat>=leaseMs?'Unknown':'Recently seen',lastHeartbeat,activeJobs:[...jobs.values()].filter(active).length,recoveryRequired};
  if(resource!=='projects')fail(404,'not_found');
  if(parts.length===2&&method==='POST'){
   shape(b,['name','brief']);if(!bounded(b.name,100)||!bounded(b.brief,8000)||projects.size>=100)fail(400,'invalid_project');
   const p={id:randomUUID(),name:b.name,brief:b.brief,revision:1,approvedRevision:null};projects.set(p.id,p);event(p,null,'project_created');return projectView(p);
  }
  if(parts.length===2&&method==='GET')return [...projects.values()].map(p=>({id:p.id,name:p.name,revision:p.revision,approvedRevision:p.approvedRevision}));
  const p=project(id);
  if(parts.length===3&&method==='GET')return projectView(p);
  if(parts.length===4&&method==='GET'&&sub==='events')return events.filter(e=>e.projectId===p.id);
  if(parts.length===4&&method==='POST'&&sub==='brief'){
   shape(b,['revision','brief']);if(b.revision!==p.revision)fail(409,'stale_revision');if(!bounded(b.brief,8000))fail(400,'invalid_brief');if([...jobs.values()].some(j=>j.projectId===p.id&&active(j)))fail(409,'cancel_active_job_first');
   p.brief=b.brief;p.revision++;p.approvedRevision=null;for(const j of jobs.values())if(j.projectId===p.id&&j.status==='queued'){j.status='cancelled';event(p,j,'scope_invalidated');}event(p,null,'brief_revised');return projectView(p);
  }
  if(parts.length===4&&method==='POST'&&sub==='approve'){
   shape(b,['revision']);if(b.revision!==p.revision)fail(409,'stale_revision');p.approvedRevision=p.revision;event(p,null,'scope_approved');return projectView(p);
  }
  if(parts.length===4&&method==='POST'&&sub==='jobs'){
   shape(b,['revision','action','dependencies']);if(b.revision!==p.revision||p.approvedRevision!==p.revision)fail(409,'approval_required');
   if(b.action!=='health_check')fail(400,'action_denied');if(!Array.isArray(b.dependencies)||b.dependencies.length>10||new Set(b.dependencies).size!==b.dependencies.length||jobs.size>=500)fail(400,'invalid_dependencies');
   for(const d of b.dependencies){const dep=job(p,d);if(dep.revision!==p.revision)fail(409,'dependency_revision_mismatch');}
   const j={id:randomUUID(),projectId:p.id,revision:p.revision,action:b.action,dependencies:[...b.dependencies],status:'queued',attempt:0,leaseId:null,leaseUntil:null};jobs.set(j.id,j);event(p,j,'queued');return publicJob(j);
  }
  if(parts.length===4&&method==='POST'&&sub==='codex-probe'){
   shape(b,['revision']);if(!codexEnabled)fail(403,'local_opt_in_required');if(b.revision!==p.revision||p.approvedRevision!==p.revision)fail(409,'approval_required');const existing=[...jobs.values()].find(j=>modelAction(j.action));if(existing){if(existing.action==='codex_probe'&&existing.projectId===p.id&&existing.revision===p.revision)return {job:publicJob(existing)};fail(409,'one_probe_per_workspace');}if(jobs.size>=500)fail(409,'job_capacity');const j={id:randomUUID(),projectId:p.id,revision:p.revision,action:'codex_probe',dependencies:[],status:'queued',attempt:0,leaseId:null,leaseUntil:null};jobs.set(j.id,j);event(p,j,'queued');return {job:publicJob(j)};
  }
  if(parts.length===4&&method==='POST'&&sub==='site-workflow'){
   shape(b,['revision']);if(!siteEnabled)fail(403,'local_opt_in_required');if(b.revision!==p.revision||p.approvedRevision!==p.revision)fail(409,'approval_required');if(p.brief!==SITE_BRIEF)fail(400,'synthetic_scope_only');
   const prior=[...jobs.values()].filter(j=>j.projectId===p.id&&j.revision===p.revision&&j.workflow==='synthetic-site-v1');if(prior.length)return {jobs:prior.map(publicJob)};
   if([...jobs.values()].some(j=>modelAction(j.action)))fail(409,'one_model_job_per_workspace');if(jobs.size>497)fail(409,'job_capacity');
   const chain=[];let prev=null,source=null;for(const action of ['codex_site','site_render','site_qa']){const j={id:randomUUID(),projectId:p.id,revision:p.revision,action,workflow:'synthetic-site-v1',dependencies:prev?[prev]:[],status:'queued',attempt:0,leaseId:null,leaseUntil:null,...(source?{siteSource:source}:{})};jobs.set(j.id,j);event(p,j,'queued');chain.push(publicJob(j));if(!source)source=j.id;prev=j.id;}return {jobs:chain};
  }
  if(parts.length===4&&method==='POST'&&sub==='professional-workflow'){
   shape(b,['revision']);if(!professionalEnabled)fail(403,'local_opt_in_required');if(b.revision!==p.revision||p.approvedRevision!==p.revision)fail(409,'approval_required');if(p.brief!==PRO_BRIEF)fail(400,'synthetic_scope_only');
   const prior=[...jobs.values()].filter(j=>j.projectId===p.id&&j.revision===p.revision&&j.workflow==='professional-v1');if(prior.length)return {jobs:prior.map(publicJob)};
   if([...jobs.values()].some(j=>modelAction(j.action)))fail(409,'one_model_workflow_per_workspace');if(jobs.size>495)fail(409,'job_capacity');const chain=[];let prev=null;
   for(const action of PRO_ACTIONS){const j={id:randomUUID(),projectId:p.id,revision:p.revision,action,workflow:'professional-v1',dependencies:prev?[prev]:[],status:'queued',attempt:0,leaseId:null,leaseUntil:null};jobs.set(j.id,j);event(p,j,'queued');chain.push(publicJob(j));prev=j.id;}return {jobs:chain};
  }
  if(parts.length===4&&method==='POST'&&sub==='workflow'){
   shape(b,['revision']);if(b.revision!==p.revision||p.approvedRevision!==p.revision)fail(409,'approval_required');
   const prior=[...jobs.values()].filter(j=>j.projectId===p.id&&j.revision===p.revision&&j.workflow==='fixed-fixture-v1');if(prior.length)return {jobs:prior.map(publicJob)};
   if(jobs.size>497)fail(409,'job_capacity');let prev=null;const chain=[];
   for(const action of ['health_check','fixture_build','fixture_qa']){const j={id:randomUUID(),projectId:p.id,revision:p.revision,action,workflow:'fixed-fixture-v1',dependencies:prev?[prev]:[],status:'queued',attempt:0,leaseId:null,leaseUntil:null};jobs.set(j.id,j);event(p,j,'queued');chain.push(publicJob(j));prev=j.id;}
   return {jobs:chain};
  }
  if(parts.length===5&&method==='POST'&&sub==='reconcile'){
   shape(b,['attempt','confirmedStopped']);const j=job(p,jid);if(b.confirmedStopped!==true||!recoveryRequired||recoveryRequired.jobId!==j.id||recoveryRequired.attempt!==b.attempt||j.status!=='interrupted')fail(409,'reconciliation_required');recoveryRequired=null;event(p,j,'founder_confirmed_worker_stopped');return publicJob(j);
  }
  if(parts.length===5&&method==='POST'&&['cancel','retry'].includes(sub)){
   shape(b,[]);const j=job(p,jid);
   if(sub==='cancel'){if(j.status==='queued')j.status='cancelled';else if(j.status==='running')j.status='cancel_requested';else fail(409,'not_cancellable');event(p,j,j.status);return publicJob(j);}
   if(modelAction(j.action)||recoveryRequired||!['failed','interrupted'].includes(j.status)||j.attempt>=2||!current(j,p))fail(409,'retry_denied');j.status='queued';event(p,j,'retry_authorized');return publicJob(j);
  }
  fail(404,'not_found');
 }
 try{transaction(()=>{lastHeartbeat=null;for(const j of jobs.values())if(active(j)){j.status='interrupted';recoveryRequired={projectId:j.projectId,jobId:j.id,attempt:j.attempt};j.leaseId=null;j.leaseUntil=null;event(project(j.projectId),j,'controller_restart_interrupted');}});}catch(e){db.close();fs.rmdirSync(lock);throw e;}
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  try{
   // Local contract only; prevent browser cross-origin requests and DNS rebinding.
   const addr=server.address();if(req.headers.host!==`127.0.0.1:${addr.port}`||req.headers.origin||req.headers['sec-fetch-site'])fail(403,'local_only');
   const a=req.headers.authorization||'';const role=eq(a,'Bearer '+founderToken)?'founder':eq(a,'Bearer '+runnerToken)?'runner':null;if(!role)fail(401,'unauthorized');
   if(!['GET','POST'].includes(req.method)||!/^\/v1(?:\/[a-zA-Z0-9-]+)+$/.test(req.url))fail(404,'not_found');
   let b={};if(req.method==='POST'){
    if(req.headers['content-type']!=='application/json')fail(415,'json_required');let chunks=[],size=0;for await(const x of req){size+=x.length;if(size>16384)fail(413,'body_limit');chunks.push(x);}try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail(400,'invalid_json');}
   }
   const outcome=transaction(()=>{expire();try{return {out:route(role,req.method,req.url,b)}}catch(e){if(e instanceof Fault)return {fault:e};throw e}});if(outcome.fault)throw outcome.fault;res.end(JSON.stringify(outcome.out));
  }catch(e){res.statusCode=e instanceof Fault?e.status:500;res.end(JSON.stringify({error:e instanceof Fault?e.message:'internal_error'}));}
 });server.requestTimeout=10000;server.headersTimeout=5000;
 server.once('close',()=>{if(!closed){closed=true;try{db.close()}finally{fs.rmdirSync(lock)}}});
 return server;
}
