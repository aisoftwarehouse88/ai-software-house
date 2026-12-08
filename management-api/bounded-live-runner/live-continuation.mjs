// One scoped continuation, never resets legacy permits. No automatic repair or retry.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {validateDesign,validatePage,renderProfessional,validateReview} from './professional-validation-v2.mjs';
export const PRIOR=Object.freeze({input:42473,cachedInput:27904,output:1197,total:43670,unknownReceipts:1});
export const MAX_NEW_TOKENS=60000, MAX_ATTEMPTS=2, MAX_DURATION_MS=420000;
const sha=b=>createHash('sha256').update(b).digest('hex');
const keys=['input','cachedInput','output','total'];
const validUsage=u=>u&&keys.every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
const put=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+'\n',{flag:'wx',flush:true,mode:0o600});
const safeReason=s=>typeof s==='string'&&/^[a-z0-9_]{1,100}$/.test(s)?s:'unclassified_failure';
export async function runContinuation({dir,design,designSha256,adapter,authorized=false,legacyCheck,processCheck,signal,now=Date.now}){
 if(!authorized||signal?.aborted)return {status:'BLOCKED',reason:'local_authorization_required',attempts:[],usage:{...PRIOR},artifact:null,review:null};
 const d=validateDesign(design);if(sha(JSON.stringify(d))!==designSha256)throw Error('design_hash_mismatch');
 if(!await processCheck()||!legacyCheck())throw Error('preflight_not_verified');
 fs.mkdirSync(dir,{mode:0o700}); // one permanent grant, no alternate retry workspace
 const deadline=now()+MAX_DURATION_MS,usage={...PRIOR},attempts=[];let artifact=null,review=null,status='INTERRUPTED',reason='continuation_unreconciled';
 put(path.join(dir,'permit.json'),{schema:1,designSha256,priorUsage:PRIOR,maxAdditionalAttempts:MAX_ATTEMPTS,maxNewMeasuredTokens:MAX_NEW_TOKENS,deadline,extraSpendingAuthorizedMYR:0,acknowledgedPriorUnknownReceipt:true});
 async function role(action,ctx){
  if(signal?.aborted||now()>=deadline||attempts.length>=MAX_ATTEMPTS||usage.unknownReceipts!==PRIOR.unknownReceipts||usage.total-PRIOR.total>=MAX_NEW_TOKENS||action!==['pro_develop','pro_review'][attempts.length])return {status:'BLOCKED',reason:'budget_deadline_or_order_denied'};
  if(!legacyCheck()||!await processCheck())return {status:'BLOCKED',reason:'process_or_legacy_check_failed'};
  const i=attempts.length+1;put(path.join(dir,`attempt-${i}-start.json`),{action,startedAt:new Date(now()).toISOString()});
  const a={action,status:'INTERRUPTED',reason:'role_result_unknown',usage:null};attempts.push(a);let r;
  try{r=await adapter.role(action,ctx,{signal})}catch{r=null}
  if(r&&['PASS','FAILED','BLOCKED','INTERRUPTED'].includes(r.status)&&(!r.usage||validUsage(r.usage))&&!(r.status==='PASS'&&!r.usage)){a.status=r.status;a.reason=safeReason(r.reason);a.usage=r.usage??null;}
  if(a.usage){for(const k of keys)usage[k]+=a.usage[k]}else usage.unknownReceipts++;
  // Closing the direct process is not a guarantee of descendant termination.
  // Never kill unrelated processes. Uncertain process state freezes this attempt.
  let clean=false;try{clean=await processCheck()}catch{};
  if(!clean||signal?.aborted){a.status='INTERRUPTED';a.reason='process_state_uncertain';}
  put(path.join(dir,`attempt-${i}-result.json`),a);
  return {...a,spec:a.status==='PASS'||a.reason==='quality_gate_revise'?r?.spec:null};
 }
 function fail(r){status=r.status==='INTERRUPTED'?'INTERRUPTED':r.status==='BLOCKED'?'BLOCKED':'FAILED';reason=r.reason;return finish()}
 function finish(){const out={status,reason,attempts,usage,artifact,review,designReused:true,designSha256,extraSpendingAuthorizedMYR:0,actualCharges:null,visualAcceptance:'pending'};put(path.join(dir,'result.json'),out);return out}
 try{
  const dev=await role('pro_develop',{design:d});if(dev.status!=='PASS')return fail(dev);
  validatePage(dev.spec,d);put(path.join(dir,'page.json'),dev.spec);
  const bytes=Buffer.from(renderProfessional(d,dev.spec),'utf8'),digest=sha(bytes),candidate=path.join(dir,'candidate.html');fs.writeFileSync(candidate,bytes,{flag:'wx',flush:true,mode:0o600});
  if(!fs.readFileSync(candidate).equals(bytes))throw Error('artifact_integrity_failed');
  const qa=await role('pro_review',{design:d,page:dev.spec});if(qa.status!=='PASS'){review=qa.spec??null;return fail(qa)}
  review=validateReview(qa.spec,digest);if(review.verdict!=='PASS'||!fs.readFileSync(candidate).equals(bytes)||!legacyCheck())throw Error('artifact_integrity_failed');
  // Threshold is measured AFTER each call; not a provider-enforced hard cap.
  if(usage.total-PRIOR.total>MAX_NEW_TOKENS||now()>=deadline)return fail({status:'BLOCKED',reason:'measured_budget_or_deadline_exceeded'});
  fs.copyFileSync(candidate,path.join(dir,'Tidy-Studio.html'),fs.constants.COPYFILE_EXCL);artifact={sha256:digest,file:'Tidy-Studio.html'};status='PASS';reason='source_qa_passed';return finish();
 }catch(e){status='INTERRUPTED';reason=e.message==='artifact_integrity_failed'?'artifact_integrity_failed':'continuation_unreconciled';artifact=null;return finish()}
}
// Only sanitized receipts; never send raw CLI events, credentials, absolute paths or logs.
export function receiptDetails(r,dir){
 const details={reason:safeReason(r.reason),attempts:r.attempts,usage:r.usage,artifactSha256:null,previewBase64:null};
 if(r.status==='PASS'){
  if(r.artifact?.file!=='Tidy-Studio.html'||r.review?.verdict!=='PASS'||r.review.artifactSha256!==r.artifact.sha256)throw Error('artifact_unverified');
  const p=path.join(dir,'Tidy-Studio.html'),st=fs.lstatSync(p);if(!st.isFile()||st.isSymbolicLink()||st.size>12000)throw Error('artifact_unverified');const b=fs.readFileSync(p);if(sha(b)!==r.artifact.sha256)throw Error('artifact_unverified');details.artifactSha256=r.artifact.sha256;details.previewBase64=b.toString('base64');
 }
 return details;
}
