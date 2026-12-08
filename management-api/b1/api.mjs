import http from 'node:http';
import {randomUUID, timingSafeEqual} from 'node:crypto';

// ASH-022 B1, local-only, volatile contract prototype. No AI/remote shell.
class Fault extends Error { constructor(status,code){super(code);this.status=status;} }
const fail=(s,c)=>{throw new Fault(s,c)};
const shape=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join('|')!==keys.slice().sort().join('|'))fail(400,'invalid_schema');};
const bounded=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
const eq=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);};
const validToken=t=>typeof t==='string'&&/^[a-zA-Z0-9_-]{32,128}$/.test(t);
export function createControl({founderToken,runnerToken,now=Date.now,leaseMs=30000,runnerId='local-poc'}={}){
 if(!validToken(founderToken)||!validToken(runnerToken)||eq(founderToken,runnerToken))throw Error('separate_test_credentials_required');
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>60000)throw Error('invalid_lease');
 const projects=new Map(),jobs=new Map(),events=[];let lastHeartbeat=null,recoveryRequired=null;
 const event=(p,j,type)=>{events.push({seq:events.length+1,at:now(),projectId:p.id,jobId:j?.id??null,type,attempt:j?.attempt??null});};
 const project=id=>{let p=projects.get(id);if(!p)fail(404,'project_not_found');return p;};
 const job=(p,id)=>{let j=jobs.get(id);if(!j||j.projectId!==p.id)fail(404,'job_not_found');return j;};
 const publicJob=j=>{const {leaseId,...safe}=j;return structuredClone(safe);};
 const projectView=p=>structuredClone({...p,jobs:[...jobs.values()].filter(j=>j.projectId===p.id).map(publicJob)});
 function expire(){for(const j of jobs.values())if(['running','cancel_requested'].includes(j.status)&&now()>=j.leaseUntil){j.status='interrupted';recoveryRequired={projectId:j.projectId,jobId:j.id,attempt:j.attempt};j.leaseId=null;j.leaseUntil=null;event(project(j.projectId),j,'lease_expired');}}
 function current(j,p){return p.approvedRevision===p.revision&&j.revision===p.revision;}
 function active(j){return ['running','cancel_requested'].includes(j.status);}
 function lease(j,b){if(!active(j)||j.leaseId!==b.leaseId||j.attempt!==b.attempt)fail(409,'stale_lease');}
 function route(role,method,url,b){
  expire(); const parts=url.split('/').filter(Boolean); const [v,resource,id,sub,jid]=parts;
  if(v!=='v1'||parts.length>5)fail(404,'not_found');
  if(role==='runner'){
   if(method!=='POST'||resource!=='runner'||parts.length!==3)fail(403,'runner_scope_denied');
   if(id==='claim'){
    shape(b,[]);lastHeartbeat=now();if(recoveryRequired||[...jobs.values()].some(active))return {job:null};
    const j=[...jobs.values()].find(j=>j.status==='queued'&&current(j,project(j.projectId))&&j.dependencies.every(d=>job(project(j.projectId),d).status==='succeeded'));
    if(!j)return {job:null};j.status='running';j.attempt++;j.leaseId=randomUUID();j.leaseUntil=now()+leaseMs;event(project(j.projectId),j,'claimed');return {job:{id:j.id,projectId:j.projectId,action:j.action,attempt:j.attempt,leaseId:j.leaseId,leaseUntil:j.leaseUntil}};
   }
   if(id==='heartbeat'||id==='result'){
    shape(b,id==='heartbeat'?['projectId','jobId','leaseId','attempt']:['projectId','jobId','leaseId','attempt','outcome']);
    const p=project(b.projectId),j=job(p,b.jobId);lease(j,b);lastHeartbeat=now();
    if(id==='heartbeat'){if(j.status==='running')j.leaseUntil=now()+leaseMs;return {cancel:j.status==='cancel_requested',leaseUntil:j.leaseUntil};}
    if(!['PASS','FAIL','CANCELLED'].includes(b.outcome))fail(400,'invalid_outcome');
    if(j.status==='cancel_requested'&&b.outcome!=='CANCELLED')fail(409,'cancellation_pending');
    if(j.status==='running'&&b.outcome==='CANCELLED')fail(409,'cancellation_not_requested');
    j.status=b.outcome==='PASS'?'succeeded':b.outcome==='FAIL'?'failed':'cancelled';j.leaseId=null;j.leaseUntil=null;event(p,j,'result_'+j.status);return publicJob(j);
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
  if(parts.length===5&&method==='POST'&&sub==='reconcile'){
   shape(b,['attempt','confirmedStopped']);const j=job(p,jid);if(b.confirmedStopped!==true||!recoveryRequired||recoveryRequired.jobId!==j.id||recoveryRequired.attempt!==b.attempt||j.status!=='interrupted')fail(409,'reconciliation_required');recoveryRequired=null;event(p,j,'founder_confirmed_worker_stopped');return publicJob(j);
  }
  if(parts.length===5&&method==='POST'&&['cancel','retry'].includes(sub)){
   shape(b,[]);const j=job(p,jid);
   if(sub==='cancel'){if(j.status==='queued')j.status='cancelled';else if(j.status==='running')j.status='cancel_requested';else fail(409,'not_cancellable');event(p,j,j.status);return publicJob(j);}
   if(recoveryRequired||!['failed','interrupted'].includes(j.status)||j.attempt>=2||!current(j,p))fail(409,'retry_denied');j.status='queued';event(p,j,'retry_authorized');return publicJob(j);
  }
  fail(404,'not_found');
 }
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
   const out=route(role,req.method,req.url,b);res.end(JSON.stringify(out));
  }catch(e){res.statusCode=e instanceof Fault?e.status:500;res.end(JSON.stringify({error:e instanceof Fault?e.message:'internal_error'}));}
 });server.requestTimeout=10000;server.headersTimeout=5000;
 return server;
}
