// Account-only acceptance extension. Historical platform proof is not a new account proof.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
import {inspectProfile,CONFIG_PIN} from './execution-profile.mjs';
import {auditReceipts} from './reconcile-report.mjs';
import {verifyFile,createContainedCapture} from './contained-capture.mjs';
const check=(v,m)=>{if(!v)throw Error(m)},sha=b=>createHash('sha256').update(b).digest('hex');
export const PRIOR_PIN='4e8ca84bb8846fa70111f4bed1f017df9e9ac96c0f3a8dc20d901ab19e1dc40d';
export const PRIOR_REPORT_SHA='d3b55b7e17d0ab17dff6a663e2152b0ffc1305c9e9c1c631b9ab21d28b43f12e';
const oldGates=['platform','teamRelease','tools','containment','processCancellation','version','login','chromium','firefox'];
const stages=new Set(['profile','spawn','initialize','config','account_before','quota','account_after','shutdown','complete']);
const codes=new Set(['profile_invalid','spawn_failed','rpc_eof','rpc_invalid','rpc_error','rpc_unexpected','rpc_limit','effective_config_unverified','account_mismatch','process_exit','process_timeout','internal_error','ok']);
export function preservedEvidence(bytes){check(sha(bytes)===PRIOR_REPORT_SHA,'historical_report_pin');const r=JSON.parse(bytes);check(r.release===PRIOR_PIN&&r.modelDispatchAllowed===false&&r.actualModelCalls===0&&r.extraSpendAuthorizedMYR===0&&r.readiness.reconciliation.state==='CLEAR'&&r.readiness.reconciliation.legacyUnresolved===0&&r.readiness.reconciliation.writePerformed===false&&oldGates.every(k=>r.readiness.gates[k]==='PASS'),'historical_report_invalid');return {reportSha256:PRIOR_REPORT_SHA,release:PRIOR_PIN,gates:Object.fromEntries(oldGates.map(k=>[k,'PREVIOUS_PASS'])),fingerprints:r.toolFingerprints};}
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
export function parseProbe(raw){const r=JSON.parse(raw);check(exact(r,['schema','stage','code','snapshot','eligible'])&&r.schema===2&&r.eligible===false&&stages.has(r.stage)&&codes.has(r.code),'probe_result_invalid');if(r.code!=='ok'){check(r.stage!=='complete'&&r.snapshot===null,'probe_result_invalid');return r}
 const s=r.snapshot,keys=['schema','accountMatches','quotaSnapshotKnown','remainingSubscriptionObserved','zeroCreditBalanceObserved','autoReloadOffVerified','primary','secondary','eligible','observedAt'];check(r.stage==='complete'&&exact(s,keys)&&s.schema===1&&s.accountMatches===true&&s.eligible===false&&s.autoReloadOffVerified===false&&['quotaSnapshotKnown','remainingSubscriptionObserved','zeroCreditBalanceObserved'].every(k=>typeof s[k]==='boolean')&&Number.isSafeInteger(s.observedAt),'provider_snapshot_invalid');
 const validWindow=(w,m)=>exact(w,['usedPercent','windowDurationMins','resetsAt'])&&typeof w.usedPercent==='number'&&w.usedPercent>=0&&w.usedPercent<=100&&w.windowDurationMins===m&&Number.isSafeInteger(w.resetsAt)&&w.resetsAt>s.observedAt&&w.resetsAt<=s.observedAt+m*60+300;
 check((s.primary===null||validWindow(s.primary,300))&&(s.secondary===null||validWindow(s.secondary,10080))&&s.quotaSnapshotKnown===Boolean(s.primary&&s.secondary)&&(!s.remainingSubscriptionObserved||s.quotaSnapshotKnown&&s.primary.usedPercent<100&&s.secondary.usedPercent<100),'provider_window_invalid');return r;
}
// A separate reviewed release must enable actual provider access after local ACL / managed layer
// acceptance. This hard gate prevents any actual CLI invocation by this development candidate.
export const PROFILE_PROVIDER_PROBE_APPROVED=false;
export async function profileAccountReadiness({root,priorReport,profileId,pythonExecutable,codexExecutable,expectedEmail,signal}={}){
 const prior=preservedEvidence(priorReport),state=auditReceipts(root);const result={schema:1,status:'BLOCKED',actualModelCalls:0,extraSpendAuthorizedMYR:0,providerCharges:null,liveDispatchAllowed:false,priorEvidence:{reportSha256:prior.reportSha256,gates:prior.gates},reconciliation:state,profile:null,diagnostic:null,providerSnapshot:null};
 if(process.platform!=='win32'||state.state!=='CLEAR'||signal?.aborted)return {...result,reason:'platform_or_state_not_clear'};
 try{const p=inspectProfile(process.env.LOCALAPPDATA,profileId);result.profile={id:p.id,configPin:p.configPin,aclVerified:false};check(p.configPin===CONFIG_PIN,'profile_pin');verifyFile(pythonExecutable,prior.fingerprints.pythonSha256);verifyFile(codexExecutable,prior.fingerprints.codexSha256);check(path.basename(codexExecutable).toLowerCase()==='codex.exe','native_executable_required');check(typeof expectedEmail==='string'&&expectedEmail.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expectedEmail),'expected_account_invalid');check(!Object.entries(process.env).some(([k,v])=>v&&/^(OPENAI_|CODEX_(API_KEY|ACCESS_TOKEN|HOME)|AZURE_OPENAI_|ANTHROPIC_API_KEY)/i.test(k)),'alternate_credentials_or_endpoint_detected');
  if(!PROFILE_PROVIDER_PROBE_APPROVED)return {...result,reason:'profile_acl_and_managed_config_review_required'};
  const capture=createContainedCapture({pythonExecutable,pythonSha256:prior.fingerprints.pythonSha256}),work=fs.mkdtempSync(path.join(os.tmpdir(),'ash-profile-probe-'));let clear=false;
  try{const r=await capture({command:pythonExecutable,args:['-I',fileURLToPath(new URL('./account-probe.py',import.meta.url))],stdin:JSON.stringify({codexExecutable,expectedEmail,profileHome:p.home,configPin:p.configPin}),cwd:work,signal,timeoutMs:30000});if(r.uncertain)return {...result,reason:'probe_process_uncertain'};clear=true;if(r.code!==0)return {...result,reason:'probe_process_exit'};const d=parseProbe(r.stdout);return {...result,diagnostic:{stage:d.stage,code:d.code},providerSnapshot:d.snapshot,reason:'billing_and_native_release_review_required'};}finally{if(clear)fs.rmSync(work,{recursive:true,force:true})}
 }catch{return {...result,reason:'profile_or_tool_validation_failed'}}
}
