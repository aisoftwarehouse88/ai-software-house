// Trusted in-process producers; no HTTP write endpoints or arbitrary execution.
import {openProjectEvidence,exactTextPatch,sha} from './project-evidence.mjs';
const key=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===ks.slice().sort().join('|');
const check=(x,m)=>{if(!x)throw Error(m)};
export function openEvidenceProducer(dbPath,plans){
 check(Array.isArray(plans)&&plans.length>0&&plans.length<=64,'invalid_evidence_plans');
 const index=new Map();for(const p of plans){check(exact(p,['project','task','mode','author','reviewer','gates'])&&key(p.project)&&key(p.task)&&!index.has(p.project+'/'+p.task),'invalid_evidence_plan');index.set(p.project+'/'+p.task,structuredClone(p))}
 const ledger=openProjectEvidence(dbPath);try{for(const p of index.values())ledger.register(p)}catch(e){ledger.close();throw e}
 function plan(project,task){const p=index.get(project+'/'+task);check(key(project)&&key(task)&&p,'evidence_scope_denied');return p}
 function summary(project,task){plan(project,task);const s=ledger.status(project,task);return {project:s.project,task:s.task,mode:s.mode,artifact:s.artifact,gates:s.gates,review:s.review,state:s.state,head:s.head,eventCount:s.history.length,websiteDelivered:false,deploymentAuthorized:false}}
 const candidate=(project,task,{base,strategy,bytes})=>{const p=plan(project,task);return ledger.candidate(project,task,{actor:p.author,base,strategy,bytes})};
 function patch(project,task,{base,bytes,edits}){plan(project,task);check(summary(project,task).artifact===base&&hex(base),'stale_candidate');return candidate(project,task,{base,strategy:'exact-text-patch',bytes:exactTextPatch(bytes,base,edits)})}
 function receipt(project,task,r,kind){const p=plan(project,task);const fields=['kind','project','task','mode','artifact','producer','status','evidenceSha256',...(kind==='check'?['gate']:[])];check(exact(r,fields)&&r.kind===kind&&r.project===project&&r.task===task&&r.mode===p.mode&&hex(r.artifact)&&hex(r.evidenceSha256),'producer_receipt_binding');check(r.producer===(kind==='check'?'deterministic-checker':p.reviewer),'producer_identity_binding');return p}
 function recordCheck(project,task,r,bytes){receipt(project,task,r,'check');check(Buffer.isBuffer(bytes)&&sha(bytes)===r.evidenceSha256,'producer_evidence_mismatch');const evidence=Buffer.from(JSON.stringify({receipt:r,evidenceBase64:bytes.toString('base64')}));return ledger.check(project,task,{artifact:r.artifact,gate:r.gate,status:r.status,evidence})}
 function recordReview(project,task,r,bytes){const p=receipt(project,task,r,'review');check(Buffer.isBuffer(bytes)&&sha(bytes)===r.evidenceSha256,'producer_evidence_mismatch');const evidence=Buffer.from(JSON.stringify({receipt:r,evidenceBase64:bytes.toString('base64')}));return ledger.review(project,task,{actor:p.reviewer,artifact:r.artifact,status:r.status,evidence})}
 return {summary,candidate,patch,recordCheck,recordReview,close:()=>ledger.close()};
}
