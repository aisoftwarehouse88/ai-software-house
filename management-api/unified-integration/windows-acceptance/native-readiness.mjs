// Read-only readiness of the same Unified Launcher. It never activates live dispatch.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {createContainedCapture,verifyFile,sha} from './contained-capture.mjs';
import {auditReceipts} from './reconcile-report.mjs';
import {verifyTeamRelease,TEAM_RELEASE} from './team-release.mjs';
const check=(x,m)=>{if(!x)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
const keys=['pythonExecutable','pythonSha256','codexExecutable','codexSha256','chromiumSha256','firefoxSha256','playwrightVersion','lxmlVersion','expectedEmail'];
export function validateToolConfig(c){check(exact(c,keys)&&typeof c.pythonExecutable==='string'&&path.isAbsolute(c.pythonExecutable)&&path.resolve(c.pythonExecutable)===c.pythonExecutable&&hex(c.pythonSha256)&&((c.codexExecutable===null&&c.codexSha256===null)||(typeof c.codexExecutable==='string'&&path.isAbsolute(c.codexExecutable)&&path.resolve(c.codexExecutable)===c.codexExecutable&&hex(c.codexSha256)))&&['chromiumSha256','firefoxSha256'].every(k=>hex(c[k]))&&['playwrightVersion','lxmlVersion'].every(k=>typeof c[k]==='string'&&/^\d+\.\d+\.\d+$/.test(c[k]))&&typeof c.expectedEmail==='string'&&c.expectedEmail.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.expectedEmail),'invalid_readiness_config');return structuredClone(c)}
// Account reading is explicitly separate from billing proof. No caller-supplied
// boolean can enable native execution in this release.
export function nativeEligibility(){return {subscriptionAllowanceAttested:false,processClear:false,noPaidCredits:false,autoReloadOff:false,accountAttested:false}}
export async function readiness({root,config=null,signal}={}){
 const state=auditReceipts(root),gates={platform:process.platform==='win32'?'PASS':'NOT_RUN',historicalState:state.state,teamRelease:'NOT_RUN',tools:'NOT_RUN',containment:'NOT_RUN',version:'NOT_RUN',login:'NOT_RUN',account:'NOT_RUN',quota:'NOT_RUN',creditBalance:'NOT_RUN',autoReload:'NOT_VERIFIED',dependencyTrust:'NOT_VERIFIED',chromium:'NOT_RUN',firefox:'NOT_RUN',processCancellation:'NOT_RUN'};
 const report={schema:1,status:'BLOCKED',liveDispatchAllowed:false,actualModelCalls:0,extraSpendAuthorizedMYR:0,providerCharges:null,gates,reconciliation:state,providerSnapshot:null};
 if(config===null||process.platform!=='win32'||signal?.aborted||state.state!=='CLEAR'&&state.state!=='NO_STATE')return report;
 const c=validateToolConfig(config);check(c.codexExecutable===null||path.basename(c.codexExecutable).toLowerCase()==='codex.exe','native_executable_required');check(!Object.entries(process.env).some(([k,v])=>v&&/^(OPENAI_|CODEX_(API_KEY|ACCESS_TOKEN|HOME)|AZURE_OPENAI_|ANTHROPIC_API_KEY)/i.test(k)),'alternate_credentials_or_endpoint_detected');
 try{verifyTeamRelease(path.join(root,'state','releases',TEAM_RELEASE));gates.teamRelease='PASS'}catch{gates.teamRelease='NOT_VERIFIED'}
 try{verifyFile(c.pythonExecutable,c.pythonSha256);if(c.codexExecutable!==null)verifyFile(c.codexExecutable,c.codexSha256);gates.tools='PASS'}catch{gates.tools='FAIL';return report}
 const capture=createContainedCapture(c),work=fs.mkdtempSync(path.join(os.tmpdir(),'ash-readiness-'));let clear=true;
 const call=async(command,args,stdin='',timeoutMs=10000)=>{const r=await capture({command,args,stdin,cwd:work,timeoutMs,signal});if(r.uncertain)clear=false;return r};
 try{
  const smoke=await call(c.pythonExecutable,['-I','-c',"import subprocess,sys; subprocess.run([sys.executable,'-I','-c','print(42)'],check=True)" ]);if(smoke.uncertain||smoke.code!==0||smoke.stdout.trim()!=='42'||smoke.processCount<3){gates.containment='FAIL';return report}gates.containment='PASS';
  const cancel=await call(c.pythonExecutable,['-I',fileURLToPath(new URL('./process-acceptance.py',import.meta.url)),fileURLToPath(new URL('./windows-job.py',import.meta.url))],'',90000);
  if(cancel.uncertain||cancel.code!==0){gates.processCancellation='FAIL';return report}const proof=JSON.parse(cancel.stdout);gates.processCancellation=proof.schema===1&&proof.wrapperCancellation===true&&proof.parentTermination===true?'PASS':'FAIL';if(gates.processCancellation!=='PASS')return report;
  const candidate='<!doctype html><html lang="en"><head><title>ASH readiness</title></head><body><h1>ASH readiness</h1></body></html>',artifact=sha(candidate);const native={chromiumSha256:c.chromiumSha256,firefoxSha256:c.firefoxSha256,playwrightVersion:c.playwrightVersion,lxmlVersion:c.lxmlVersion};const b=await call(c.pythonExecutable,['-I',fileURLToPath(new URL('./website-validator.py',import.meta.url))],JSON.stringify({candidate,artifact,requiredCopy:['ASH readiness'],native}),60000);if(!b.uncertain&&b.code===0){const tests=JSON.parse(b.stdout);for(const id of ['chromium','firefox']){const t=tests.find(z=>z.id===id);if(t&&['PASS','FAIL','NOT_RUN'].includes(t.status)&&t.digest===sha(JSON.stringify({artifact,id,status:t.status,detail:t.detail})))gates[id]=t.status}}
  if(!clear||signal?.aborted)return report;
  if(c.codexExecutable===null)return report;
  verifyFile(c.codexExecutable,c.codexSha256);const v=await call(c.codexExecutable,['--version']);if(v.uncertain||v.code!==0||v.stdout.trim()!=='codex-cli 0.174.0'){gates.version='FAIL';return report}gates.version='PASS';
  const l=await call(c.codexExecutable,['login','status']);if(l.uncertain||l.code!==0||[l.stdout,l.stderr].map(x=>x.trim()).filter(Boolean).join('\n')!=='Logged in using ChatGPT'){gates.login='FAIL';return report}gates.login='PASS';
  verifyFile(c.codexExecutable,c.codexSha256);const p=await call(c.pythonExecutable,['-I',fileURLToPath(new URL('./account-probe.py',import.meta.url))],JSON.stringify({codexExecutable:c.codexExecutable,expectedEmail:c.expectedEmail}),30000);if(!p.uncertain&&p.code===0){const a=JSON.parse(p.stdout);if(a.schema===1&&a.eligible===false&&a.autoReloadOffVerified===false){report.providerSnapshot=a;gates.account=a.accountMatches===true?'PASS':'FAIL';gates.quota=a.remainingSubscriptionObserved===true?'PASS':a.quotaSnapshotKnown===true?'FAIL':'NOT_VERIFIED';gates.creditBalance=a.zeroCreditBalanceObserved===true?'PASS':'NOT_VERIFIED'}}
  if(!clear||signal?.aborted)return report;
  // Cancellation cannot be certified from killing the wrapper alone. A separate
  // actual Windows process-tree observation is required; no inference allowed.
  return report;
 }catch{return report}finally{if(clear)fs.rmSync(work,{recursive:true,force:true})}
}
