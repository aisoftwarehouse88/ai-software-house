// DEC-028 fixed Tidy Studio workflow candidate. Trusted local coordinator; no remote or live launcher.
import fs from 'node:fs';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';import {createHash,randomUUID} from 'node:crypto';
import {openBugControl,fingerprint} from './bug-control.mjs';
import {validateDesign,validatePage,validateReview,renderProfessional} from './professional-validation-v2.mjs';
import {validateAdaptive} from './adaptive-role-adapter-v2.mjs';
import {rubric,reviewEvidence} from './qa-rubric.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');const digest=x=>sha(JSON.stringify(x));const project='tidy-studio-adaptive-v2-poc';
const priorUsage={input:42473,cachedInput:27904,output:1197,total:43670,unknownReceipts:1};
const def=(module,test,checks)=>({module,test,expected:'frozen_contract_pass',checks,strategies:['targeted','rebuild_section','simplify_structure','alternate_layout','minimal_contract']});
const defs=[def('frontend','valid_page',['schema_and_semantics']),def('frontend','hero_quality',['hero_cta','hero_lead']),def('frontend','service_quality',['service_cards','service_headings']),def('frontend','process_contact',['process_list','contact_cta'])];
const ids=defs.map(x=>fingerprint(project,x));
const qaDefs=Object.keys(rubric).map(k=>def('source_qa',k,[k]));
const qaIds=qaDefs.map(x=>fingerprint(project,x));
const definitions=[...defs,...qaDefs];
const allIds=[...ids,...qaIds];
const qaChecks=(review,page,design)=>{const e=reviewEvidence(review,{page,design});return Object.fromEntries(qaDefs.map((d,i)=>[qaIds[i],{artifactSha256:digest(page),checks:{[d.test]:e[d.test]}}]));};
const clone=structuredClone;const usageOK=u=>u&&['input','cachedInput','output','total'].every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
const sessionOK=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(s);
const reasonOK=s=>typeof s==='string'&&/^[a-z0-9_]{1,100}$/.test(s)?s:'unclassified_failure';
function sum(a,b){return {input:a.input+b.input,cachedInput:a.cachedInput+b.cachedInput,output:a.output+b.output,total:a.total+b.total};}
const walk=(a,out=[])=>{if(Array.isArray(a))for(const n of a){if(n&&typeof n==='object'&&!Array.isArray(n)){out.push(n);walk(n.children,out)}}return out};
export function evaluate(page,design){let valid=false;try{validatePage(page,design);valid=true}catch{}const sections=valid?Object.fromEntries(page.sections.map(s=>[s.id,walk(s.nodes)])):{};const h=sections.hero??[],s=sections.services??[],p=sections.process??[],c=sections.contact??[];const checks=[{schema_and_semantics:valid},{hero_cta:h.some(n=>n.tag==='a'&&n.href==='#services'),hero_lead:h.some(n=>n.tag==='p'&&n.classes.includes('lead'))},{service_cards:s.filter(n=>n.tag==='article'&&n.classes.includes('card')).length>=2,service_headings:s.filter(n=>n.tag==='h3').length>=2},{process_list:p.some(n=>['ol','ul'].includes(n.tag)&&n.children.length>=2),contact_cta:c.some(n=>n.tag==='a')}];return Object.fromEntries(ids.map((id,i)=>[id,{artifactSha256:digest(page),checks:checks[i]}]));}
const passed=e=>Object.values(e.checks).every(Boolean);
const regresses=(before,after)=>ids.some(id=>Object.keys(before[id].checks).some(k=>before[id].checks[k]&&!after[id].checks[k]));
const roleIds={repair:'AGT-005',mentor:'AGT-003',cto:'AGT-001',review:'AGT-010'};
// The durable pending checkpoint covers only a known completed role. A crash in an
// uncommitted cross-database transition remains fail-closed, never replayed.
export function openAdaptiveV2({dir,design,initialPage=null,now=Date.now}){
 design=validateDesign(design);fs.mkdirSync(dir,{recursive:true,mode:0o700});const lock=path.join(dir,'workflow.lock');fs.mkdirSync(lock);let db,bugs,busy=false;
 try{db=new DatabaseSync(path.join(dir,'workflow.sqlite'));db.exec(`PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS steps(id TEXT PRIMARY KEY,kind TEXT NOT NULL,defect TEXT,outcome TEXT); CREATE TABLE IF NOT EXISTS roles(id TEXT PRIMARY KEY,step TEXT NOT NULL,kind TEXT NOT NULL,session TEXT UNIQUE,receipt TEXT);`);
 const get=k=>db.prepare('SELECT v FROM state WHERE k=?').get(k)?.v;const put=(k,v)=>db.prepare('INSERT INTO state VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v));const val=k=>JSON.parse(get(k));const pin=digest({design,project,definitions,rubric,version:2});
 if(!get('pin')){db.exec('BEGIN IMMEDIATE');try{for(const [k,v] of Object.entries({pin,page:initialPage,terminal:null,pending:null,review:null,initialized:false}))put(k,v);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}else if(val('pin')!==pin)throw Error('scope_pin_mismatch');
 bugs=openBugControl({file:path.join(dir,'bugs.sqlite'),project,definitions,now});
 if(!val('initialized')){if(db.prepare('SELECT id FROM steps LIMIT 1').get())throw Error('initialization_uncertain');for(const [id,e] of Object.entries(evaluate(val('page'),design)))bugs.observe(id,e);put('initialized',true)}
 const active=()=>db.prepare('SELECT * FROM steps WHERE outcome IS NULL').all();
 const begin=(kind,defect)=>{const id=randomUUID();db.prepare('INSERT INTO steps VALUES(?,?,?,NULL)').run(id,kind,defect??null);return id;};
 const end=(id,o)=>db.prepare('UPDATE steps SET outcome=? WHERE id=? AND outcome IS NULL').run(JSON.stringify(o),id);
 // Validate a pending stage against the exact completed role receipt and open bug reservation.
 function pendingSafe(p){if(!p)return false;const a=active(),b=bugs.summary().active;if(a.length!==1||a[0].id!==p.step||a[0].defect!==p.defect||!b||b.id!==p.reservation||b.bug!==p.defect||digest(val('page'))!==p.pageHash)return false;const roles=db.prepare('SELECT kind,session,receipt FROM roles WHERE step=? ORDER BY rowid').all(p.step);const expected=p.stage==='cto'?'mentor':p.stage==='qa_retest'?'repair':null;if(!expected||a[0].kind!==(expected==='mentor'?'rca':'repair')||b.kind!==a[0].kind||roles.length!==1||roles[0].kind!==expected||roles[0].session!==p.completed.session||!roles[0].receipt||JSON.stringify(JSON.parse(roles[0].receipt))!==JSON.stringify({status:'PASS',reason:p.completed.reason,usage:p.completed.usage})||!usageOK(p.completed.usage))return false;return true;}
 function report(){const all=db.prepare('SELECT r.kind,r.session,r.receipt,s.defect FROM roles r JOIN steps s ON r.step=s.id ORDER BY r.rowid').all(),usage={...priorUsage};const roles=all.map(a=>{const r=a.receipt?JSON.parse(a.receipt):null;if(usageOK(r?.usage))Object.assign(usage,sum(usage,r.usage));else usage.unknownReceipts++;return {role:roleIds[a.kind],kind:a.kind,defect:a.defect,session:a.session,status:r?.status??'UNRECONCILED',reason:r?.reason??'missing_receipt',usage:r?.usage??null}});const terminal=val('terminal'),pending=val('pending');let artifact=terminal?.artifact??null;let status=(active().length||bugs.summary().frozen||pending)&&!pendingSafe(pending)?'INTERRUPTED':terminal?.status??(pending?'CHECKPOINTED':'IN_PROGRESS');if(artifact){try{if(status!=='PASS')throw Error('unverified_artifact');if(sha(fs.readFileSync(path.join(dir,artifact.file)))!==artifact.sha256)throw Error('artifact_integrity')}catch{status='INTERRUPTED';artifact=null}}return {status,terminal,pendingStage:pendingSafe(pending)?pending.stage:null,usage,roles,bugs:bugs.summary().bugs,artifact,visualAcceptance:'pending'};}
 function finishReview(step,review,page){const html=renderProfessional(design,page),artifact={file:'Tidy-Studio.html',sha256:sha(html)};validateReview(review,artifact.sha256);if(review.verdict!=='PASS'||bugs.summary().bugs.some(b=>b.status!=='RESOLVED'))throw Error('acceptance_not_met');fs.writeFileSync(path.join(dir,artifact.file),html,{flag:'wx',flush:true,mode:0o600});if(sha(fs.readFileSync(path.join(dir,artifact.file)))!==artifact.sha256)throw Error('artifact_integrity');put('terminal',{status:'PASS',reason:'source_qa_passed',artifact,review});end(step,{status:'PASS'});return {status:'PASS'};}
 async function advance({adapter,gate,authorized=false,deadline,signal}){
  if(busy)return {status:'BLOCKED',reason:'concurrent_step'};busy=true;
  try{if(!authorized||!Number.isSafeInteger(deadline)||now()>=deadline||signal?.aborted)return {status:'BLOCKED',reason:'phase_not_authorized'};
  const pending=val('pending');if((active().length||bugs.summary().frozen||pending)&&!pendingSafe(pending))return {status:'INTERRUPTED',reason:'unreconciled_step'};if(val('terminal'))return {status:val('terminal').status,reason:'terminal_state'};
  const g=await gate();if(signal?.aborted||now()>=deadline||g?.eligible!==true||g.extraSpendMYR!==0||g.quotaVerified!==true||g.processClear!==true)return {status:'BLOCKED',reason:'dispatch_ineligible'};
  const page=val('page'),before=evaluate(page,design),all=bugs.summary().bugs,priorReview=val('review');
  const candidates=all.filter(b=>['OPEN','RCA_REQUIRED'].includes(b.status)&&(passed(before[ids[0]])||b.id===ids[0]));
  const b=pending?all.find(b=>b.id===pending.defect):candidates.sort((a,b)=>allIds.indexOf(a.id)-allIds.indexOf(b.id))[0];
  if(!b&&all.some(x=>x.status!=='RESOLVED')){put('terminal',{status:'BLOCKED',reason:'unresolved_defects'});return {status:'BLOCKED',reason:'unresolved_defects'}}
  if(!pending&&!b&&priorReview?.verdict==='PASS'){const step=begin('delivery',null);try{return finishReview(step,priorReview,page)}catch{return {status:'INTERRUPTED',reason:'delivery_integrity'}}}
  const kind=pending?(pending.stage==='cto'?'rca':'repair'):b?(b.status==='RCA_REQUIRED'?'rca':'repair'):'review';
  const step=pending?.step??begin(kind,b?.id);let reservation;
  async function invoke(role,ctx){const id=randomUUID();db.prepare('INSERT INTO roles VALUES(?,?,?,NULL,NULL)').run(id,step,role);let r;try{r=await adapter.role(role,ctx,{signal,timeoutMs:Math.min(180000,deadline-now())})}catch{}if(!r||!usageOK(r.usage)||!sessionOK(r.session)||!['PASS','FAILED'].includes(r.status)||db.prepare('SELECT id FROM roles WHERE session=?').get(r.session))throw Error('role_receipt_uncertain');let spec=null,status=r.status,reason=reasonOK(r.reason);if(status==='PASS'){try{spec=validateAdaptive(role,r.spec,ctx)}catch{status='FAILED';reason='role_output_invalid';}}const receipt={status,reason,usage:r.usage};db.prepare('UPDATE roles SET session=?,receipt=? WHERE id=?').run(r.session,JSON.stringify(receipt),id);const post=await gate();if(post?.processClear!==true||post?.extraSpendMYR!==0)throw Error('post_role_gate_uncertain');return {...receipt,session:r.session,spec};}
  try{
   if(kind==='review'){
    const r=await invoke('review',{design,page});if(r.status!=='PASS'){put('terminal',{status:'BLOCKED',reason:'source_review_invalid'});end(step,{status:'BLOCKED'});return {status:'BLOCKED',reason:'source_review_invalid'}}
    const evidence=qaChecks(r.spec,page,design);for(const [id,e] of Object.entries(evidence))bugs.observe(id,e);put('review',r.spec);
    if(r.spec.verdict==='PASS')return finishReview(step,r.spec,page);end(step,{status:'TRIAGED'});return {status:'PROGRESS',state:'QA_TRIAGED'};
   }
   const isQA=qaIds.includes(b.id),definition=definitions[allIds.indexOf(b.id)],oldEvidence=isQA?qaChecks(priorReview,page,design):before;
   const defect={id:b.id,module:definition.module,test:definition.test,checks:oldEvidence[b.id].checks,qaFindings:isQA?priorReview.findings.filter(f=>f.location===definition.test):[]};
   reservation=pending?{id:pending.reservation}:bugs.reserve(b.id,kind,{eligible:true,extraSpendMYR:0,quotaVerified:true,processClear:true,deadline});
   // Clear the pending marker BEFORE starting the next role; any crash after this point
   // is ambiguous and must not repeat the role. Eligibility was checked before this transition.
   if(pending)put('pending',null);
   const checkpoint=(stage,completed,extra={})=>{put('pending',{stage,step,defect:b.id,reservation:reservation.id,pageHash:digest(page),completed,...extra});return {status:'PROGRESS',state:'CHECKPOINTED',stage};};
   function completeRepair(u,selected,ev,accepted,reason,nextReview){const s=bugs.finish(reservation.id,{status:'COMPLETED',usage:u,evidence:ev[b.id],decision:null});put('page',selected);if(isQA){for(const id of qaIds)if(id!==b.id)bugs.observe(id,ev[id]);put('review',nextReview);}else{for(const id of ids)if(id!==b.id)bugs.observe(id,ev[id]);}end(step,{status:s.status,accepted,reason});return {status:'PROGRESS',defect:b.id,state:s.status,accepted};}
   if(kind==='repair'){
    if(pending){const candidate=pending.candidate;if(digest(candidate)!==digest(pending.completed.spec))throw Error('checkpoint_candidate_mismatch');validatePage(candidate,design);if(regresses(before,evaluate(candidate,design)))throw Error('checkpoint_regression');const r=await invoke('review',{design,page:candidate});if(r.status!=='PASS')throw Error('qa_retest_invalid');const after=qaChecks(r.spec,candidate,design);const regression=qaIds.some(id=>passed(oldEvidence[id])&&!passed(after[id]));const accepted=!regression;return completeRepair(sum(pending.completed.usage,r.usage),accepted?candidate:page,accepted?after:oldEvidence,accepted,accepted?'qa_retested':'cross_qa_regression',accepted?r.spec:priorReview);}
    const r=await invoke('repair',{design,page,defect,strategy:b.strategy,prior:b.history.slice(-12),mentor:b.history.filter(x=>x.kind==='rca').at(-1)?.decision??null,qaFindings:defect.qaFindings});const candidate=r.status==='PASS'?r.spec:page,after=evaluate(candidate,design);const accepted=r.status==='PASS'&&!regresses(before,after);
    if(isQA){if(!accepted||digest(candidate)===digest(page))return completeRepair(r.usage,page,oldEvidence,false,accepted?'unchanged_candidate':'invalid_or_regression',priorReview);return checkpoint('qa_retest',r,{candidate});}
    return completeRepair(r.usage,accepted?candidate:page,accepted?after:before,accepted,accepted?'candidate_checked':r.status==='FAILED'?'invalid_output':'cross_defect_regression',null);
   }
   const last=b.history.filter(x=>x.kind==='repair').at(-1);if(!last)throw Error('rca_evidence_missing');const strategies=definition.strategies.filter(s=>!b.usedStrategies.includes(s));if(!strategies.length)strategies.push(b.strategy);const ctx={design,page,defect,prior:b.history.slice(-12),evidenceAttempt:last.id,strategies};
   if(!pending){const m=await invoke('mentor',ctx);if(m.status!=='PASS')throw Error('mentor_output_invalid');return checkpoint('cto',m);}
   const m=pending.completed;validateAdaptive('mentor',m.spec,ctx);const c=await invoke('cto',{design,defect,prior:ctx.prior,proposal:m.spec});if(c.status!=='PASS')throw Error('cto_output_invalid');const decision={mentorSession:m.session,ctoSession:c.session,verdict:m.spec.verdict==='CONTINUE'&&c.spec.verdict==='CONTINUE'?'CONTINUE':'PAUSE',strategy:m.spec.strategy,evidenceAttempt:m.spec.evidenceAttempt,rationale:m.spec.rationale,testPlan:m.spec.testPlan};const s=bugs.finish(reservation.id,{status:'COMPLETED',usage:sum(m.usage,c.usage),evidence:null,decision});end(step,{status:s.status});return {status:'PROGRESS',defect:b.id,state:s.status};
  }catch(e){return {status:'INTERRUPTED',reason:reasonOK(e?.message)}}
  }finally{busy=false;}
 }
 async function runPhase(opts){let r;do{r=await advance(opts)}while(r.status==='PROGRESS'&&!opts.signal?.aborted&&now()<opts.deadline);return r.status==='PROGRESS'?{status:'BLOCKED',reason:'phase_window_ended'}:r;}
 return {advance,runPhase,report,close(){if(busy)throw Error('active_execution');bugs.close();db.close();fs.rmdirSync(lock)}};
 }catch(e){bugs?.close();db?.close();fs.rmdirSync(lock);throw e;}
}
