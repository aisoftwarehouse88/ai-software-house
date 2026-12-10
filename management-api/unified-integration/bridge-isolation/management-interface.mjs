// Local-only trusted management interface. Explicit bearer scope; no live inference or shell.
import http from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {LEGACY,ALIGNED,TEAM_RELEASE,QA_RELEASE} from './release-controller.mjs';
import {TEAM_PROJECT} from './team-release.mjs';
export const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const key=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x);
export const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
export const validScope=x=>exact(x,['project','action','release'])&&key(x.project)&&([LEGACY,ALIGNED].includes(x.release)?x.action==='fixture_check':x.project===TEAM_PROJECT&&(x.release===TEAM_RELEASE?['team_evidence','team_fixture'].includes(x.action):x.release===QA_RELEASE&&x.action==='qa_evidence'));
export const validRequest=x=>exact(x,['id','project','action','release'])&&key(x.id)&&validScope({project:x.project,action:x.action,release:x.release});
export const binding=x=>digest({id:x.id,project:x.project,release:x.release,action:x.action});
const check=(x,m)=>{if(!x)throw Error(m)};
const eq=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a,'utf8'),Buffer.from(b,'utf8'));
const safeErr=e=>['unknown_job','job_conflict','project_scope_denied','release_not_registered','unreconciled_execution','completion_evidence_missing','not_reconcilable','qa_historical_dependency','historical_import_exists','qa_import_exists','orphan_job_workspace'].includes(e?.message)?e.message:'operation_denied';
export function publicJob(j){
 check(validRequest({id:j.id,project:j.project,action:j.action,release:j.release})&&j.binding===binding(j)&&['QUEUED','RUNNING','INTERRUPTED','PASS'].includes(j.state),'job_integrity');
 const r=j.receipt;
 // The raw receipt, source, logs and filesystem locations never cross this interface.
 let summary=null;
 if(j.state==='PASS'){
  check(r&&r.binding===j.binding&&r.release===j.release&&r.project===j.project&&r.actualModelCalls===0&&r.websiteDelivered===false,'receipt_integrity');
  summary={sha256:digest(r),mode:r.mode,candidateState:r.candidateState??null,artifactSha256:r.artifactSha256??null,candidateSourceSha256:r.candidateSourceSha256??null,actualModelCalls:0,websiteDelivered:false,sourcePromoted:false,acceptanceComplete:false,gates:r.gates?{firefox:r.gates.firefox,independentHtmlReview:r.gates.independentHtmlReview,liveWebsiteAcceptance:r.gates.liveWebsiteAcceptance}:null};
 }else check(r===null,'receipt_integrity');
 return {id:j.id,project:j.project,action:j.action,release:j.release,binding:j.binding,state:j.state,receipt:summary};
}
export function validPublicJob(j,request){
 if(!exact(j,['id','project','action','release','binding','state','receipt'])||!validRequest(request)||!['id','project','action','release'].every(k=>j[k]===request[k])||j.binding!==binding(request)||!['QUEUED','RUNNING','INTERRUPTED','PASS'].includes(j.state))return false;
 if(j.state!=='PASS')return j.receipt===null;
 const r=j.receipt;if(!exact(r,['sha256','mode','candidateState','artifactSha256','candidateSourceSha256','actualModelCalls','websiteDelivered','sourcePromoted','acceptanceComplete','gates'])||!hex(r.sha256)||r.actualModelCalls!==0||r.websiteDelivered!==false||r.sourcePromoted!==false||r.acceptanceComplete!==false)return false;
 if(request.action==='fixture_check')return r.mode==='fixture_only'&&r.candidateState===null&&hex(r.artifactSha256)&&r.candidateSourceSha256===null&&r.gates===null;
 if(request.action==='qa_evidence')return r.mode==='archived_qa_evidence_only'&&r.candidateState==='FRAMEWORK_CANDIDATE_PARTIALLY_VERIFIED'&&r.artifactSha256===null&&hex(r.candidateSourceSha256)&&exact(r.gates,['firefox','independentHtmlReview','liveWebsiteAcceptance'])&&Object.values(r.gates).every(x=>x==='NOT_RUN');
 return r.mode===(request.action==='team_evidence'?'historical_evidence_only':'synthetic_fixture_only')&&r.candidateState==='CANDIDATE_REVIEWED_TESTS_PENDING'&&r.artifactSha256===null&&hex(r.candidateSourceSha256)&&r.gates===null;
}
export async function startManagement({controller,readToken,operateToken,scopes,evidence=null,workflow=null,mutationAllowed=()=>true}){
 check(controller&&hex(readToken)&&hex(operateToken)&&readToken!==operateToken&&Array.isArray(scopes)&&scopes.length>0&&scopes.length<=64&&scopes.every(validScope),'invalid_management_config');
 check(evidence===null||(exact(evidence,['token','scopes','summary'])&&hex(evidence.token)&&evidence.token!==readToken&&evidence.token!==operateToken&&typeof evidence.summary==='function'&&Array.isArray(evidence.scopes)&&evidence.scopes.length>0&&evidence.scopes.length<=64&&evidence.scopes.every(x=>exact(x,['project','task'])&&key(x.project)&&key(x.task))),'invalid_evidence_config');
 check(typeof mutationAllowed==='function'&&(workflow===null||(evidence!==null&&exact(workflow,['status'])&&typeof workflow.status==='function')),'invalid_workflow_config');
 const evidenceAllowed=new Set((evidence?.scopes??[]).map(x=>x.project+'/'+x.task));
 const allowed=new Set(scopes.map(x=>digest({project:x.project,action:x.action,release:x.release})));let origin;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Type','application/json; charset=utf-8');
  const send=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data))};
  try{
   if(req.headers.host!==new URL(origin).host||req.headers.origin||req.headers['sec-fetch-site']==='cross-site')return send(403,{error:'origin_denied'});
   const auth=req.headers.authorization??'';const operator=eq(auth,'Bearer '+operateToken),reader=eq(auth,'Bearer '+readToken),evidenceReader=evidence!==null&&eq(auth,'Bearer '+evidence.token);if(!operator&&!reader&&!evidenceReader)return send(401,{error:'unauthorized'});
   if(req.url==='/v1/evidence/status'||req.url==='/v1/workflow/status'){
    if(!evidenceReader)return send(403,{error:'evidence_scope_denied'});
    if(req.url==='/v1/workflow/status'&&!workflow)return send(404,{error:'route_denied'});
    if(req.method!=='POST')return send(404,{error:'route_denied'});
    if(req.headers['content-type']!=='application/json')return send(415,{error:'content_type'});
    let size=0;const chunks=[];for await(const b of req){size+=b.length;if(size>4096){res.setHeader('Connection','close');return send(413,{error:'body_limit'})}chunks.push(b)}
    let x;try{x=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(400,{error:'invalid_json'})}
    if(!exact(x,['project','task'])||!key(x.project)||!key(x.task))return send(400,{error:'invalid_request'});
    if(!evidenceAllowed.has(x.project+'/'+x.task))return send(403,{error:'evidence_scope_denied'});
    const summary=(req.url==='/v1/workflow/status'?workflow.status:evidence.summary)(x.project,x.task);return send(200,summary);
   }
   if(evidenceReader)return send(403,{error:'evidence_read_only'});
   if(req.url==='/v1/health'&&req.method==='GET')return send(200,{status:'READY',mode:'deterministic_only',liveDispatchAllowed:false});
   if(req.method!=='POST'||!['/v1/status','/v1/create','/v1/run','/v1/reconcile'].includes(req.url))return send(404,{error:'route_denied'});
   if(req.url!=='/v1/status'&&!operator)return send(403,{error:'read_only'});
   if(req.headers['content-type']!=='application/json')return send(415,{error:'content_type'});
   let size=0;const chunks=[];for await(const b of req){size+=b.length;if(size>4096){res.setHeader('Connection','close');return send(413,{error:'body_limit'})}chunks.push(b)}
   let x;try{x=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(400,{error:'invalid_json'})}
   if(!validRequest(x))return send(400,{error:'invalid_request'});
   if(!allowed.has(digest({project:x.project,action:x.action,release:x.release})))return send(403,{error:'scope_denied'});
   if(req.url!=='/v1/status'&&!mutationAllowed(x))return send(409,{error:'service_busy_or_closed'});
   let j;if(req.url==='/v1/create')j=controller.createPinned(x);else{j=controller.status(x.id,x.project);if(j.binding!==binding(x))return send(409,{error:'job_binding_mismatch'});if(req.url==='/v1/run')j=controller.run(x.id,x.project);if(req.url==='/v1/reconcile')j=controller.reconcile(x.id,x.project)}
   // create returns database row with NULL receipt or JSON string; use verified status.
   j=controller.status(j.id,j.project);const out=publicJob(j);check(validPublicJob(out,x),'public_receipt_invalid');return send(200,out);
  }catch(e){const why=safeErr(e);return send(why==='unknown_job'?404:409,{error:why})}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=40;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);origin='http://127.0.0.1:'+server.address().port;resolve()})});
 return {origin,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
// Client only supports the fixed loopback interface. No arbitrary destinations or redirects.
export function managementClient(origin,token,fetcher=fetch){
 check(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin)&&hex(token),'invalid_client_config');
 return async(action,request)=>{check(['status','create','run','reconcile'].includes(action)&&validRequest(request),'invalid_client_request');const r=await fetcher(origin+'/v1/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(request),redirect:'error',signal:AbortSignal.timeout(130000)});const t=await r.text();check(t.length<=20000,'response_limit');const data=JSON.parse(t);if(r.status===404&&data.error==='unknown_job'&&action==='status')return null;check(r.ok&&validPublicJob(data,request),'management_request_denied');return data};
}
