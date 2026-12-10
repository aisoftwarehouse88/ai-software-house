// Read-only reconciliation of durable state. Unknown usage or partial ledger writes
// are never repaired by editing history or assuming a process has stopped.
import fs from 'node:fs';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';import {createHash} from 'node:crypto';
import {verifyCompletion} from './completion-evidence.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),hash=x=>sha(JSON.stringify(x)),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),key=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x),uuid=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
const check=(v,m)=>{if(!v)throw Error(m)};
const tables=['live_workflow_state','live_workflow_steps','live_role_attempts','live_role_phases'];
export function auditReceipts(root){
 check(path.isAbsolute(root)&&path.resolve(root)===root,'invalid_state_root');
 if(!fs.existsSync(root))return {schema:1,state:'NO_STATE',attempts:[],scopes:[],legacyUnresolved:null,writePerformed:false};
 check(fs.realpathSync(root)===root&&fs.lstatSync(root).isDirectory(),'unsafe_state_root');
 if(fs.existsSync(path.join(root,'instance.lock')))return {schema:1,state:'BLOCKED_ACTIVE_OR_UNCERTAIN',attempts:[],scopes:[],legacyUnresolved:null,writePerformed:false};
 const file=path.join(root,'state','release-control.sqlite');if(!fs.existsSync(file))return {schema:1,state:'NO_STATE',attempts:[],scopes:[],legacyUnresolved:null,writePerformed:false};
 check(fs.realpathSync(file)===file&&fs.lstatSync(file).isFile()&&fs.lstatSync(file).nlink===1,'unsafe_state_db');
 const d=new DatabaseSync(file,{readOnly:true});try{d.exec('PRAGMA query_only=ON; BEGIN');const names=new Set(d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name));check(names.has('jobs'),'legacy_schema_uncertain');const report={schema:1,state:'CLEAR',attempts:[],scopes:[],legacyUnresolved:0,writePerformed:false};
 if(names.has('jobs'))report.legacyUnresolved+=d.prepare("SELECT COUNT(*) n FROM jobs WHERE state IS NULL OR state!='PASS'").get().n;
 if(names.has('local_acceptance'))report.legacyUnresolved+=d.prepare("SELECT COUNT(*) n FROM local_acceptance WHERE state='RUNNING' OR (state='COMPLETED' AND (json_extract(receipt,'$.usage') IS NULL OR json_extract(receipt,'$.status') IN ('INTERRUPTED','BLOCKED'))) ").get().n;
 if(names.has('acceptance_rca'))report.legacyUnresolved+=d.prepare("SELECT COUNT(*) n FROM acceptance_rca WHERE state!='COMPLETED' OR receipt IS NULL OR json_extract(receipt,'$.usage') IS NULL OR json_extract(receipt,'$.status') IN ('INTERRUPTED','BLOCKED')").get().n;
 if(tables.some(t=>names.has(t))){check(tables.every(t=>names.has(t))&&names.has('project_evidence_plans')&&names.has('project_evidence_events'),'schema_uncertain');
 const markers=new Map();if(names.has('live_role_completion'))for(const m of d.prepare('SELECT * FROM live_role_completion').all()){const row=d.prepare('SELECT * FROM live_role_attempts WHERE id=?').get(m.id);check(row,'orphan_completion');verifyCompletion(d,row,m);markers.set(m.id,m)}
 const used=new Set(),scopeSet=new Set();
 for(const r of d.prepare('SELECT * FROM live_workflow_state ORDER BY project,task').all()){
  check(key(r.project)&&key(r.task)&&hex(r.pin)&&hash(JSON.parse(r.snapshot))===r.snapshot_hash,'snapshot_integrity');const s=JSON.parse(r.snapshot);check(s.project===r.project&&s.task===r.task&&s.intakePin===r.pin&&Number.isSafeInteger(s.seq)&&s.seq>=0,'snapshot_binding');scopeSet.add(r.project+'/'+r.task);
  const plan=d.prepare('SELECT plan_hash FROM project_evidence_plans WHERE project=? AND task=?').get(r.project,r.task),head=d.prepare('SELECT digest FROM project_evidence_events WHERE project=? AND task=? ORDER BY seq DESC LIMIT 1').get(r.project,r.task),candidate=d.prepare("SELECT payload FROM project_evidence_events WHERE project=? AND task=? AND json_extract(body,'$.kind')='candidate' ORDER BY seq DESC LIMIT 1").get(r.project,r.task);check(plan,'missing_evidence_plan');
  const ledgerMatches=Boolean(s.head===(head?.digest??plan.plan_hash)&&((s.candidate===null&&!candidate)||(typeof s.candidate==='string'&&candidate&&sha(candidate.payload)===sha(s.candidate))));
  const steps=d.prepare('SELECT * FROM live_workflow_steps WHERE project=? AND task=? ORDER BY seq').all(r.project,r.task);let action=ledgerMatches?'NONE':'PARTIAL_LEDGER_REQUIRES_REVIEW';check(steps.length===s.seq+Number(steps.at(-1)?.result===null),'step_count');
  for(const [i,x] of steps.entries()){
   const v=JSON.parse(x.reservation);check(x.seq===i+1&&v.seq===x.seq&&v.stage===x.stage&&hash(v)===x.reservation_hash,'reservation_integrity');
   if(v.context){check(uuid(v.context.attempt)&&v.context.project===r.project&&v.context.task===r.task&&v.context.intakePin===r.pin,'context_binding');const a=d.prepare('SELECT * FROM live_role_attempts WHERE id=?').get(v.context.attempt);if(a){check(!used.has(a.id)&&a.context_hash===hash(v.context)&&a.phase===v.phase&&a.project===r.project&&a.task===r.task,'role_binding');used.add(a.id)}}
   if(x.result!==null){const y=JSON.parse(x.result);check(hash(y)===x.result_hash&&y.stage===x.stage&&hex(y.snapshotAfter),'result_integrity');if(i+1===s.seq)check(y.snapshotAfter===r.snapshot_hash,'checkpoint_binding');if(y.receipt){const a=d.prepare('SELECT receipt_hash FROM live_role_attempts WHERE id=?').get(v.context?.attempt);check(a?.receipt_hash===y.receipt,'receipt_link')}}else{check(x.result_hash===null&&i===steps.length-1&&v.snapshotHash===r.snapshot_hash&&v.head===s.head,'pending_binding');if(ledgerMatches){const a=v.context?d.prepare('SELECT * FROM live_role_attempts WHERE id=?').get(v.context.attempt):null;action=!v.context?'RECHECK_DETERMINISTIC_SAME_HEAD':!a?'RESUME_RESERVED_NO_DISPATCH':a.receipt&&JSON.parse(a.receipt).status==='COMPLETED'?'REPLAY_EXISTING_RECEIPT':a.receipt===null&&markers.has(a.id)?'RECOVER_DURABLE_COMPLETION':'UNKNOWN_REQUIRES_EXTERNAL_EVIDENCE'}}
  }
  report.scopes.push({project:r.project,task:r.task,stage:s.stage,action,ledgerMatches});
 }
 for(const r of d.prepare('SELECT project,task FROM live_workflow_steps').all())check(scopeSet.has(r.project+'/'+r.task),'orphan_step');
 for(const r of d.prepare('SELECT * FROM live_role_attempts ORDER BY rowid').all()){
  const ctx=JSON.parse(r.context);check(uuid(r.id)&&key(r.project)&&key(r.task)&&hash(ctx)===r.context_hash&&ctx.attempt===r.id&&ctx.project===r.project&&ctx.task===r.task,'role_context_integrity');const phase=d.prepare('SELECT * FROM live_role_phases WHERE id=?').get(r.phase);check(phase&&hash(JSON.parse(phase.spec))===phase.pin,'phase_integrity');const p=JSON.parse(phase.spec);check(p.project===r.project&&p.task===r.task&&p.intakePin===ctx.intakePin&&p.mode===r.mode,'phase_binding');
  let state='PENDING_UNKNOWN',usageKnown=false;if(r.receipt!==null){const x=JSON.parse(r.receipt);check(hash(x)===r.receipt_hash&&x.attempt===r.id&&x.contextHash===r.context_hash&&x.phase===r.phase&&x.session===r.session&&x.project===r.project&&x.task===r.task&&x.mode===r.mode,'receipt_integrity');const u=x.usage;usageKnown=!!u&&['input','cachedInput','output','total'].every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;state=x.status==='COMPLETED'&&usageKnown&&r.session?'KNOWN_COMPLETED':x.status==='INVALID_REPLY'&&usageKnown?'KNOWN_INVALID_REPLY':'UNKNOWN_REQUIRES_EXTERNAL_EVIDENCE'}else {check(r.receipt_hash===null&&r.session===null,'pending_integrity');if(markers.has(r.id))state='DURABLE_COMPLETION_PENDING_COMMIT'};if(!used.has(r.id))state='ORPHAN_REQUIRES_REVIEW';report.attempts.push({attempt:r.id,project:r.project,task:r.task,mode:r.mode,state,usageKnown,receiptDigest:r.receipt_hash??null});
 }
 }
 if(report.legacyUnresolved||report.attempts.some(x=>!['KNOWN_COMPLETED','KNOWN_INVALID_REPLY','DURABLE_COMPLETION_PENDING_COMMIT'].includes(x.state))||report.scopes.some(x=>['UNKNOWN_REQUIRES_EXTERNAL_EVIDENCE','PARTIAL_LEDGER_REQUIRES_REVIEW'].includes(x.action)))report.state='FROZEN';else if(report.scopes.some(x=>x.action!=='NONE')||report.attempts.some(x=>x.state==='DURABLE_COMPLETION_PENDING_COMMIT'))report.state='RECOVERY_REQUIRED';
 d.exec('COMMIT');if(fs.existsSync(path.join(root,'instance.lock')))return {...report,state:'BLOCKED_ACTIVE_OR_UNCERTAIN'};return report;
 }catch{return {schema:1,state:'FROZEN_INTEGRITY_UNCERTAIN',attempts:[],scopes:[],legacyUnresolved:null,writePerformed:false}}finally{d.close()}
}
