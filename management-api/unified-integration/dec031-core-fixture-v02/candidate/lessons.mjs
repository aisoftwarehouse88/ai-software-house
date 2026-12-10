// V02: narrow, trusted-local synthetic CTA lesson; never a live memory approval.
// Existing controller, journal and ledger verify their own records. No new runtime or database.
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {hash,sha} from '../runtime/native-roles.mjs';
import {livePlan,openLiveController,GATES} from '../runtime/live-controller.mjs';
import {openEvidenceProducer} from '../runtime/evidence-producer.mjs';
import {openProjectEvidence} from '../runtime/project-evidence.mjs';
import {defectFingerprint} from '../runtime/defect-policy.mjs';
import {verifyCompletion} from '../runtime/completion-evidence.mjs';
export const STATIC_SERVICE_BRIEF='Create a fictional home-cleaning service website with a clear service description and local contact CTA. Static, no forms, no real customer data, no external assets.';
const kind='static-service-required-cta-v1',correction='visible-approved-cta';
const ensure=(ok,msg)=>assert.ok(ok,msg);
function fixturePath(p){ensure(typeof p==='string'&&path.isAbsolute(p)&&path.basename(p)==='fixture.sqlite'&&fs.existsSync(p)&&fs.realpathSync(p)===p&&fs.lstatSync(p).isFile(),'owned_fixture_db_required');}
function applicable(req){return req?.mode==='fixture'&&req.task==='landing'&&req.extraSpendAuthorizedMYR===0&&req.brief===STATIC_SERVICE_BRIEF&&Array.isArray(req.requiredCopy)&&req.requiredCopy.length===2&&req.requiredCopy[0]==='Maple Cleaning'&&typeof req.requiredCopy[1]==='string'&&/^[A-Za-z ]+$/.test(req.requiredCopy[1])&&req.requiredCopy[1].trim().length>0&&req.requiredCopy[1]!=='Explore our services';}
const scoped=(db,table,p,t)=>db.prepare(`SELECT * FROM ${table} WHERE project=? AND task=?`).all(p,t); // table names are internal constants only
const parse=JSON.parse;
// Deliberately narrow: the known one-repair synthetic CTA demonstration, not a general memory grant.
function derive(dbPath,req){
 fixturePath(dbPath);ensure(applicable(req),'lesson_scope_or_intake');const e=livePlan(req),{project:p,task:t}=req;const db=new DatabaseSync(dbPath,{readOnly:true});let producer,controller,ledger;
 try{
  // Check all existing evidence tables and exact state before opening existing accessors (which initialize schema if absent).
  for(const name of ['live_workflow_state','live_workflow_steps','project_evidence_plans','project_evidence_events','live_role_phases','live_role_attempts','live_role_completion'])ensure(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name),'lesson_missing_source_tables');
  const rows=scoped(db,'live_workflow_state',p,t),plans=scoped(db,'project_evidence_plans',p,t);ensure(rows.length===1&&plans.length===1&&rows[0].pin===e.pin&&plans[0].plan===JSON.stringify(e.plan)&&plans[0].plan_hash===hash(e.plan),'lesson_source_binding');
  const s=parse(rows[0].snapshot);ensure(s.stage==='FIXTURE_VERIFIED'&&s.mode==='fixture'&&s.project===p&&s.task===t&&s.intakePin===e.pin&&rows[0].snapshot_hash===hash(s),'lesson_source_not_verified');
  // Use actual controller status, not caller booleans. This adapter is structurally non-executable.
  const deny=()=>{throw Error('lesson_verification_cannot_dispatch')};
  producer=openEvidenceProducer(dbPath,[e.plan]);controller=openLiveController({dbPath,producer,prepared:{mode:'fixture',entries:[e],adapter:{mode:'fixture',preflight:deny,invoke:deny},localEligibility:async()=>false}});
  const status=controller.status(p,t);ensure(status.state==='FIXTURE_VERIFIED'&&status.review==='ACCEPT'&&status.intakePin===e.pin&&status.mode==='fixture'&&status.actualModelCalls===0&&status.usage.synthetic===true&&status.usage.unknownReceipts===0&&status.usage.total===0&&GATES.every(g=>status.gates[g]==='PASS')&&Object.keys(status.gates).length===GATES.length,'lesson_controller_not_verified');
  ledger=openProjectEvidence(dbPath);const l=ledger.status(p,t);ensure(l.state==='FIXTURE_VERIFIED'&&l.mode==='fixture'&&l.artifact===status.artifact&&l.head===s.head&&l.review==='ACCEPT','lesson_ledger_binding');
  const steps=db.prepare('SELECT * FROM live_workflow_steps WHERE project=? AND task=? ORDER BY seq').all(p,t);
  assert.deepEqual(steps.map(x=>x.stage),['DEVELOP','CHECK','REPAIR','CHECK','REVIEW','QA'],'lesson_requires_known_cta_repair');
  const result=steps.map(x=>parse(x.result)),reservation=steps.map(x=>parse(x.reservation));
  // Controller status checks all step/receipt hashes, committed results and final checkpoint.
  const events=db.prepare('SELECT * FROM project_evidence_events WHERE project=? AND task=? ORDER BY seq').all(p,t).map(x=>({...x,event:parse(x.body),bytes:Buffer.from(x.payload)}));
  const candidates=events.filter(x=>x.event.kind==='candidate');ensure(candidates.length===2,'lesson_candidate_count');
  const [first,last]=candidates,initial=first.event.artifact,final=last.event.artifact;
  ensure(initial!==final&&final===status.artifact&&sha(first.bytes)===initial&&sha(last.bytes)===final&&last.event.base===initial&&sha(s.candidate)===final,'lesson_artifact_binding');
  ensure(!first.bytes.toString().includes(req.requiredCopy[1])&&last.bytes.toString().includes(req.requiredCopy[1]),'lesson_cta_not_corrected');
  function gates(tests,artifact,expectedFail,index){
   ensure(Array.isArray(tests)&&tests.length===GATES.length,'lesson_complete_gate_list');
   for(let i=0;i<GATES.length;i++){const z=tests[i],id=GATES[i],want=expectedFail&&id==='required-copy'?'FAIL':'PASS';ensure(z?.id===id&&z.status===want&&z.detail==='SYNTHETIC CONTROL ONLY '+id&&z.digest===hash({artifact,id,status:z.status,detail:z.detail}),'lesson_gate_provenance');
    const row=events[index+i],body=row?.event,stored=JSON.parse(row?.bytes.toString()??'null'),bytes=Buffer.from(stored?.evidenceBase64??'','base64');
    ensure(body?.kind==='check'&&body.artifact===artifact&&body.gate===id&&body.status===z.status&&stored?.receipt?.project===p&&stored.receipt.task===t&&stored.receipt.mode==='fixture'&&stored.receipt.artifact===artifact&&stored.receipt.gate===id&&stored.receipt.status===z.status&&stored.receipt.evidenceSha256===sha(bytes)&&hash(parse(bytes.toString()))===hash({artifact,...z}),'lesson_check_ledger_binding');
   }
  }
  ensure(events.length===2+2*GATES.length+1&&first.seq===1&&last.seq===GATES.length+2,'lesson_ledger_sequence');
  gates(result[1].tests,initial,true,1);gates(result[3].tests,final,false,GATES.length+2);assert.deepEqual(s.tests,result[3].tests,'lesson_snapshot_tests');
  const receipts=[];for(const i of [0,2,4,5]){const v=reservation[i],ctx=v.context,row=db.prepare('SELECT * FROM live_role_attempts WHERE id=?').get(ctx?.attempt),marker=db.prepare('SELECT * FROM live_role_completion WHERE id=?').get(ctx?.attempt);
   ensure(row?.receipt&&marker&&row.project===p&&row.task===t&&row.mode==='fixture'&&ctx.project===p&&ctx.task===t&&ctx.intakePin===e.pin&&ctx.brief===req.brief+'\nRequired copy: '+JSON.stringify(req.requiredCopy)&&hash(ctx)===row.context_hash,'lesson_role_scope');
   const r=verifyCompletion(db,row,marker);ensure(r.status==='COMPLETED'&&r.mode==='fixture'&&r.stage===steps[i].stage&&r.engine.model==='scripted-fixture'&&r.engine.version==='fixture-dec031'&&r.engine.engineRelease===sha('dec031-fixture-v1')&&r.usage.total===0&&hash(r)===result[i].receipt,'lesson_role_provenance');receipts.push(r);
  }
  const [develop,repair,review,qa]=receipts;ensure(new Set(receipts.map(x=>x.session)).size===4&&develop.artifact===null&&sha(develop.reply.html)===initial&&repair.artifact===initial&&sha(repair.reply.html)===final&&review.artifact===final&&qa.artifact===final&&review.reply.decision==='ACCEPT'&&qa.reply.decision==='ACCEPT'&&s.review===review.attempt&&s.qa===qa.attempt,'lesson_role_artifact_binding');
  assert.deepEqual(reservation[4].context.testEvidence,result[3].tests,'lesson_review_tests');assert.deepEqual(reservation[5].context.testEvidence,result[3].tests,'lesson_qa_tests');
  const accept=events.at(-1),body=JSON.parse(accept.bytes.toString()),acceptBytes=Buffer.from(body.evidenceBase64,'base64');ensure(accept.event.kind==='review'&&accept.event.artifact===final&&accept.event.status==='ACCEPT'&&body.receipt.project===p&&body.receipt.task===t&&body.receipt.mode==='fixture'&&body.receipt.artifact===final&&body.receipt.status==='ACCEPT'&&body.receipt.evidenceSha256===sha(acceptBytes),'lesson_acceptance_binding');assert.deepEqual(parse(acceptBytes.toString()),{review:hash(review),qa:hash(qa),tests:result[3].tests},'lesson_review_qa_ledger_binding');
  const scope='check-required-copy:required-copy',d=s.defects[scope],definition={project:p,task:t,id:'required-copy',expected:hash([e.pin,'check-required-copy','required-copy'])};ensure(d?.state==='RESOLVED'&&d.last.artifact===final&&d.last.checks['required-copy']===true&&d.last.digest===hash({artifact:final,checks:d.last.checks})&&d.fingerprint===defectFingerprint(definition)&&hash(d.definition)===hash(definition)&&d.events.some(x=>x.kind==='repair'&&x.attempt===repair.attempt&&x.artifact===final&&x.evidence===d.last.digest),'lesson_defect_binding');
  return {schema:2,kind,mode:'SYNTHETIC_REVIEW_ONLY',sourceProject:p,sourceTask:t,sourceIntake:e.intake,intakePin:e.pin,initialArtifact:initial,sourceArtifact:final,defectFingerprint:d.fingerprint,correction,regression:'required-copy',reviewReceipt:hash(review),qaReceipt:hash(qa),evidenceHead:l.head,finalTestsPin:hash(result[3].tests),version:2,applicability:'fictional-static-service-site',approval:'FIXTURE_ONLY'};
 }finally{ledger?.close();controller?.close();producer?.close();db.close()}
}
export function saveFixtureLesson(dbPath,req){ensure(arguments.length===2,'caller_evidence_not_accepted');const record=derive(dbPath,req),pin=hash(record);const db=new DatabaseSync(dbPath);try{db.exec('CREATE TABLE IF NOT EXISTS fixture_lessons (kind TEXT PRIMARY KEY, record TEXT NOT NULL, pin TEXT NOT NULL)');db.prepare('INSERT INTO fixture_lessons VALUES(?,?,?)').run(kind,JSON.stringify(record),pin);return {record,pin}}finally{db.close()}}
export function getFixtureLesson(dbPath,req){if(!applicable(req))return null;livePlan(req);fixturePath(dbPath);const db=new DatabaseSync(dbPath,{readOnly:true});let row;try{if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='fixture_lessons'").get())return null;row=db.prepare('SELECT record,pin FROM fixture_lessons WHERE kind=?').get(kind)}finally{db.close()}
 if(!row)return null;const stored=parse(row.record);ensure(hash(stored)===row.pin,'lesson_pin_mismatch');ensure(stored.schema===2&&stored.version===2&&stored.mode==='SYNTHETIC_REVIEW_ONLY'&&stored.approval==='FIXTURE_ONLY'&&stored.correction===correction,'lesson_version_or_approval');const record=derive(dbPath,stored.sourceIntake);assert.deepEqual(stored,record,'lesson_rederived_record_mismatch');if(req.project===record.sourceProject)return null;return Object.freeze({record,pin:row.pin});}
