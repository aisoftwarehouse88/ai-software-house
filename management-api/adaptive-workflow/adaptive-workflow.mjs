// DEC-028 fixed Tidy Studio workflow candidate. Trusted local coordinator; no remote or live launcher.
import fs from 'node:fs';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';import {createHash,randomUUID} from 'node:crypto';
import {openBugControl,fingerprint} from './bug-control.mjs';
import {validateDesign,validatePage,validateReview,renderProfessional} from './professional-validation-v2.mjs';
import {validateAdaptive} from './adaptive-role-adapter.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');const digest=x=>sha(JSON.stringify(x));const project='tidy-studio-adaptive-poc';
const priorUsage={input:42473,cachedInput:27904,output:1197,total:43670,unknownReceipts:1};
const def=(module,test,checks)=>({module,test,expected:'frozen_contract_pass',checks,strategies:['targeted','rebuild_section','simplify_structure','alternate_layout','minimal_contract']});
const defs=[def('frontend','valid_page',['schema_and_semantics']),def('frontend','hero_quality',['hero_cta','hero_lead']),def('frontend','service_quality',['service_cards','service_headings']),def('frontend','process_contact',['process_list','contact_cta'])];
const ids=defs.map(x=>fingerprint(project,x));
const clone=structuredClone;const usageOK=u=>u&&['input','cachedInput','output','total'].every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
const sessionOK=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(s);
const reasonOK=s=>typeof s==='string'&&/^[a-z0-9_]{1,100}$/.test(s)?s:'unclassified_failure';
function sum(a,b){return {input:a.input+b.input,cachedInput:a.cachedInput+b.cachedInput,output:a.output+b.output,total:a.total+b.total};}
const walk=(a,out=[])=>{if(Array.isArray(a))for(const n of a){if(n&&typeof n==='object'&&!Array.isArray(n)){out.push(n);walk(n.children,out)}}return out};
export function evaluate(page,design){let valid=false;try{validatePage(page,design);valid=true}catch{}const sections=valid?Object.fromEntries(page.sections.map(s=>[s.id,walk(s.nodes)])):{};const h=sections.hero??[],s=sections.services??[],p=sections.process??[],c=sections.contact??[];const checks=[{schema_and_semantics:valid},{hero_cta:h.some(n=>n.tag==='a'&&n.href==='#services'),hero_lead:h.some(n=>n.tag==='p'&&n.classes.includes('lead'))},{service_cards:s.filter(n=>n.tag==='article'&&n.classes.includes('card')).length>=2,service_headings:s.filter(n=>n.tag==='h3').length>=2},{process_list:p.some(n=>['ol','ul'].includes(n.tag)&&n.children.length>=2),contact_cta:c.some(n=>n.tag==='a')}];return Object.fromEntries(ids.map((id,i)=>[id,{artifactSha256:digest(page),checks:checks[i]}]));}
const passed=e=>Object.values(e.checks).every(Boolean);
const regresses=(before,after)=>ids.some(id=>Object.keys(before[id].checks).some(k=>before[id].checks[k]&&!after[id].checks[k]));
const roleIds={repair:'AGT-005',mentor:'AGT-003',cto:'AGT-001',review:'AGT-010'};
export function openAdaptive({dir,design,initialPage=null,now=Date.now}){
 design=validateDesign(design);fs.mkdirSync(dir,{recursive:true,mode:0o700});const lock=path.join(dir,'workflow.lock');fs.mkdirSync(lock);let db,bugs;
 try{db=new DatabaseSync(path.join(dir,'workflow.sqlite'));db.exec(`PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS steps(id TEXT PRIMARY KEY, kind TEXT NOT NULL, defect TEXT, outcome TEXT); CREATE TABLE IF NOT EXISTS roles(id TEXT PRIMARY KEY,step TEXT NOT NULL,kind TEXT NOT NULL,session TEXT UNIQUE,receipt TEXT);`);const get=k=>db.prepare('SELECT v FROM state WHERE k=?').get(k)?.v;const put=(k,v)=>db.prepare('INSERT INTO state VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v));const val=k=>JSON.parse(get(k));const pin=digest({design,project,defs});if(!get('pin')){db.exec('BEGIN IMMEDIATE');try{put('pin',pin);put('page',initialPage);put('terminal',null);put('initialized',false);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}else if(val('pin')!==pin)throw Error('scope_pin_mismatch');
 bugs=openBugControl({file:path.join(dir,'bugs.sqlite'),project,definitions:defs,now});
 if(!val('initialized')){if(db.prepare('SELECT id FROM steps LIMIT 1').get())throw Error('initialization_uncertain');for(const [id,e] of Object.entries(evaluate(val('page'),design)))bugs.observe(id,e);put('initialized',true)}
 const active=()=>db.prepare('SELECT id FROM steps WHERE outcome IS NULL').get();
 function report(){const all=db.prepare('SELECT r.kind,r.session,r.receipt,s.defect FROM roles r JOIN steps s ON r.step=s.id ORDER BY r.rowid').all();const usage={...priorUsage};const roles=all.map(a=>{const r=a.receipt?JSON.parse(a.receipt):null;if(usageOK(r?.usage))Object.assign(usage,sum(usage,r.usage));else usage.unknownReceipts++;return {role:roleIds[a.kind],kind:a.kind,defect:a.defect,session:a.session,status:r?.status??'UNRECONCILED',reason:r?.reason??'missing_receipt',usage:r?.usage??null}});const terminal=val('terminal');let artifact=terminal?.artifact??null;let status=active()||bugs.summary().frozen?'INTERRUPTED':terminal?.status??'IN_PROGRESS';if(artifact){try{if(sha(fs.readFileSync(path.join(dir,artifact.file)))!==artifact.sha256)throw Error('artifact_integrity')}catch{status='INTERRUPTED';artifact=null}}return {status,terminal,usage,roles,bugs:bugs.summary().bugs,artifact,visualAcceptance:'pending'};}
 function begin(kind,defect){const id=randomUUID();db.prepare('INSERT INTO steps VALUES(?,?,?,NULL)').run(id,kind,defect??null);return id;}
 function end(id,outcome){db.prepare('UPDATE steps SET outcome=? WHERE id=? AND outcome IS NULL').run(JSON.stringify(outcome),id);}
 async function advance({adapter,gate,authorized=false,deadline,signal}){
  if(!authorized||!Number.isSafeInteger(deadline)||now()>=deadline||signal?.aborted)return {status:'BLOCKED',reason:'phase_not_authorized'};
  if(active()||bugs.summary().frozen)return {status:'INTERRUPTED',reason:'unreconciled_step'};
  if(val('terminal'))return {status:val('terminal').status,reason:'terminal_state'};
  const revision=db.prepare('SELECT COUNT(*) n FROM steps').get().n;const page=val('page'),before=evaluate(page,design),all=bugs.summary().bugs;
  // Initial invalid page makes dependent content tests meaningless. Prioritize the validity defect.
  const candidates=all.filter(b=>['OPEN','RCA_REQUIRED'].includes(b.status)&&(passed(before[ids[0]])||b.id===ids[0]));
  const b=candidates.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id))[0];
  if(!b&&all.some(x=>x.status!=='RESOLVED')){put('terminal',{status:'BLOCKED',reason:'unresolved_defects'});return {status:'BLOCKED',reason:'unresolved_defects'}}
  const kind=b?(b.status==='RCA_REQUIRED'?'rca':'repair'):'review';
  const eligibility=async()=>{if(signal?.aborted||now()>=deadline)return null;const g=await gate();return g?.eligible===true&&g.extraSpendMYR===0&&g.quotaVerified===true&&g.processClear===true?{...g,deadline}:null;};
  const g=await eligibility();if(!g)return {status:'BLOCKED',reason:'dispatch_ineligible'};
  if(active()||bugs.summary().frozen||val('terminal')||db.prepare('SELECT COUNT(*) n FROM steps').get().n!==revision)return {status:'BLOCKED',reason:'concurrent_or_terminal_step'};
  const step=begin(kind,b?.id);let reservation;
  async function invoke(role,ctx){const x=await eligibility();if(!x)throw Error('gate_changed_after_reservation');const id=randomUUID();db.prepare('INSERT INTO roles VALUES(?,?,?,NULL,NULL)').run(id,step,role);let r;try{r=await adapter.role(role,ctx,{signal,timeoutMs:Math.min(180000,deadline-now())})}catch{};
   if(!r||!usageOK(r.usage)||!sessionOK(r.session)||!['PASS','FAILED'].includes(r.status)||db.prepare('SELECT id FROM roles WHERE session=?').get(r.session)){throw Error('role_receipt_uncertain');}
   let spec=null,status=r.status,reason=reasonOK(r.reason);if(status==='PASS'){try{spec=validateAdaptive(role,r.spec,ctx)}catch{status='FAILED';reason='role_output_invalid';}}
   const receipt={status,reason,usage:r.usage};db.prepare('UPDATE roles SET session=?,receipt=? WHERE id=?').run(r.session,JSON.stringify(receipt),id);
   // Store complete receipt before checking post-process state, so measured usage is not lost on uncertainty.
   const post=await gate();if(post?.processClear!==true||post?.extraSpendMYR!==0)throw Error('post_role_gate_uncertain');return {...receipt,session:r.session,spec};}
  try{
   if(kind==='review'){
    const r=await invoke('review',{design,page});if(r.status!=='PASS'||r.spec.verdict!=='PASS'){put('terminal',{status:'BLOCKED',reason:'source_review_requires_triage',review:r.spec});end(step,{status:'BLOCKED'});return {status:'BLOCKED',reason:'source_review_requires_triage'}}
    const html=renderProfessional(design,page),artifact={file:'Tidy-Studio.html',sha256:sha(html)};validateReview(r.spec,artifact.sha256);fs.writeFileSync(path.join(dir,artifact.file),html,{flag:'wx',flush:true,mode:0o600});if(sha(fs.readFileSync(path.join(dir,artifact.file)))!==artifact.sha256)throw Error('artifact_integrity');put('terminal',{status:'PASS',reason:'source_qa_passed',artifact,review:r.spec});end(step,{status:'PASS'});return {status:'PASS'};
   }
   reservation=bugs.reserve(b.id,kind,g);const definition=defs[ids.indexOf(b.id)],defect={id:b.id,module:definition.module,test:definition.test,checks:before[b.id].checks};
   if(kind==='repair'){
    const r=await invoke('repair',{design,page,defect,strategy:b.strategy,prior:b.history.slice(-12),mentor:b.history.filter(x=>x.kind==='rca').at(-1)?.decision??null});const candidate=r.status==='PASS'?r.spec:page,after=evaluate(candidate,design);const accepted=r.status==='PASS'&&!regresses(before,after);const selected=accepted?candidate:page,ev=accepted?after:before;
    const s=bugs.finish(reservation.id,{status:'COMPLETED',usage:r.usage,evidence:ev[b.id],decision:null});put('page',selected);for(const id of ids)if(id!==b.id)bugs.observe(id,ev[id]);end(step,{status:s.status,accepted,reason:accepted?'candidate_checked':r.status==='FAILED'?'invalid_output':'cross_defect_regression'});return {status:'PROGRESS',defect:b.id,state:s.status,accepted};
   }
   const last=b.history.filter(x=>x.kind==='repair').at(-1);if(!last)throw Error('rca_evidence_missing');const strategies=definition.strategies.filter(s=>!b.usedStrategies.includes(s));if(!strategies.length)strategies.push(b.strategy);const ctx={design,page,defect,prior:b.history.slice(-12),evidenceAttempt:last.id,strategies};const m=await invoke('mentor',ctx);if(m.status!=='PASS')throw Error('mentor_output_invalid');const c=await invoke('cto',{design,defect,prior:ctx.prior,proposal:m.spec});if(c.status!=='PASS')throw Error('cto_output_invalid');const decision={mentorSession:m.session,ctoSession:c.session,verdict:m.spec.verdict==='CONTINUE'&&c.spec.verdict==='CONTINUE'?'CONTINUE':'PAUSE',strategy:m.spec.strategy,evidenceAttempt:m.spec.evidenceAttempt,rationale:m.spec.rationale,testPlan:m.spec.testPlan};const s=bugs.finish(reservation.id,{status:'COMPLETED',usage:sum(m.usage,c.usage),evidence:null,decision});end(step,{status:s.status});return {status:'PROGRESS',defect:b.id,state:s.status};
  }catch(e){ // Leave reserved step unresolved. Never replay an ambiguous model call.
    return {status:'INTERRUPTED',reason:reasonOK(e?.message)};
  }
 }
 async function runPhase(opts){let result;do{result=await advance(opts);}while(result.status==='PROGRESS'&&!opts.signal?.aborted&&now()<opts.deadline);return result.status==='PROGRESS'?{status:'BLOCKED',reason:'phase_window_ended'}:result;}
 return {advance,runPhase,report,close(){bugs.close();db.close();fs.rmdirSync(lock)}};
 }catch(e){bugs?.close();db?.close();fs.rmdirSync(lock);throw e;}
}
