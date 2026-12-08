// Fixed, scoped Windows continuation. No new quota or execution permit on restart.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createInterface} from 'node:readline/promises';
import {readCheckpoint,DESIGN_HASH} from './recover-professional.mjs';
import {legacyEvidence,resolveFixture} from './staged-release.mjs';
import {prepare} from './unified-launch.mjs';
import {createAdapter,capture,minimalEnv,checkEnvironment} from './codex-adapter-v3.mjs';
import {resolveWindowsTarget} from './native-transport-v2.mjs';
import {schemaSpec} from './structured-schema.mjs';
import {ownedCapture} from './integrated-execution.mjs';
import {runContinuation,receiptDetails} from './live-continuation.mjs';
import {githubAPI,openJournal,listen} from './remote-v3.mjs';
const oldRelease='20bd80d4b4a7aa72075424b8612fc0c88411e90da81b07ffa085171493d0efc7';
const oldArtifact='733d749783a26312a1ab8dfe8bdd2c8f54647c939e6253f6c334923905d66e9e';
const safeReason=e=>typeof e?.message==='string'&&/^[a-z0-9_]{1,100}$/.test(e.message)?e.message:'local_or_network_error';
export function noCodexRunning(env){
 const sr=Object.entries(env).find(([k])=>k.toLowerCase()==='systemroot')?.[1];if(!sr)return false;
 const s="$ErrorActionPreference='Stop'; $p=@(Get-Process -Name codex -ErrorAction SilentlyContinue); [Console]::WriteLine($p.Count)";
 const r=spawnSync(path.join(sr,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(s,'utf16le').toString('base64')],{encoding:'utf8',timeout:10000,maxBuffer:10000,env,windowsHide:true,shell:false});
 return !r.error&&r.status===0&&r.stdout.trim()==='0';
}
export async function verifiedMigration(root){
 const state=path.join(root,'runner-managed');if(fs.existsSync(path.join(state,'remote-v2-state','runner.lock')))throw Error('stop_previous_runner_first');
 if(!fs.existsSync(path.join(state,'state','active-fixture.json')))throw Error('verified_migration_required');
 resolveFixture({legacyRoot:root,expectedManifest:oldRelease});
 const p=await prepare({legacyRoot:root,source:path.join(root,'runner-bootstrap','payload'),expectedManifest:oldRelease,execute:()=>{throw Error('fixture_rerun_denied')}});
 const v=p.result();if(v.artifactSha256!==oldArtifact||v.modelCalls!==0||v.legacyKnownTokens!==43670||v.legacyUnknownReceipts!==1||v.liveDispatchAllowed!==false)throw Error('migration_receipt_mismatch');
 const snap=JSON.stringify(legacyEvidence(root));return {design:readCheckpoint(root).design,designSha256:DESIGN_HASH,check:()=>{try{return !fs.existsSync(path.join(state,'remote-v2-state','runner.lock'))&&JSON.stringify(legacyEvidence(root))===snap&&p.result().artifactSha256===oldArtifact}catch{return false}}};
}
export async function checkSchemaHelp({target,env,cwd,execute=capture,signal}){
 const r=await execute({command:target.command,args:[...target.prefix,'exec','--help'],cwd,env,timeoutMs:15000,signal});
 return !r.uncertain&&r.code===0&&/(^|\s)--output-schema(?:\s|=|$)/m.test(r.stdout||'');
}
// No live CLI until one local affirmative response after actual version/login/help checks.
export async function main(){
 const base=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(base),managed=path.join(root,'runner-managed');
 const token=process.env.ASH_BRIDGE_TOKEN,release=process.env.ASH_LIVE_PIN;delete process.env.ASH_BRIDGE_TOKEN;delete process.env.ASH_LIVE_PIN;delete process.env.ASH_REMOTE_LIVE_OPT_IN;
 if(process.platform!=='win32'||Number(process.versions.node.split('.')[0])<22||!checkEnvironment(process.env)||!(/^[a-f0-9]{64}$/).test(release??''))throw Error('windows_clean_environment_required');
 const signal=new AbortController(),stop=()=>signal.abort();process.on('SIGINT',stop);process.on('SIGTERM',stop);
 const api=githubAPI(token,4);await api.verify();const legacy=await verifiedMigration(root);
 const dir=path.join(managed,'live-continuation-v1'),env=minimalEnv(process.env);let journal;
 try{journal=openJournal(path.join(managed,'remote-v3-state'));console.log('UNIFIED RUNNER READY - bounded continuation only. Existing records preserved.');
 await listen({api,journal,release,signal:signal.signal,execute:async action=>{
  if(action!=='professional_resume'||fs.existsSync(dir)||!legacy.check())throw Error('continuation_not_eligible');
  const blocked=reason=>({status:'FAIL',details:receiptDetails({status:'BLOCKED',reason,attempts:[],usage:{input:42473,cachedInput:27904,output:1197,total:43670,unknownReceipts:1}},dir)});
  if(!noCodexRunning(env))return blocked('existing_codex_process_or_check_failed');
  const preflightDir=fs.mkdtempSync(path.join(os.tmpdir(),'ash-live-preflight-'));let target,ready,help;
  try{target=resolveWindowsTarget(env,{cwd:preflightDir});const a=createAdapter({enabled:false,env,spec:(mode,_env,ctx)=>schemaSpec(target,mode,ctx,base)});ready=await a.preflight({cwd:preflightDir,signal:signal.signal});help=ready.status==='PASS'&&await checkSchemaHelp({target,env,cwd:preflightDir,signal:signal.signal});}finally{fs.rmSync(preflightDir,{recursive:true,force:true});}
  if(!help||!noCodexRunning(env)||!legacy.check()||signal.signal.aborted)return blocked('schema_or_process_preflight_failed');
  console.log('LIVE PREFLIGHT PASS (version/login/schema help, saved design and legacy receipt; no inference).');
  const rl=createInterface({input:process.stdin,output:process.stdout});let answer;try{answer=await rl.question('Reuse saved design. Authorize max TWO NEW role attempts (Developer, then QA), 60000 new measured-token threshold, prior 1 unknown receipt retained. Confirm approved ChatGPT account, remaining subscription allowance, no paid credits, auto reload OFF, no other Codex tasks. Type Y to proceed, N to stop: ',{signal:signal.signal});}finally{rl.close()}
  if(answer!=='Y')return blocked('local_authorization_declined');
  // Model calls use only the native schema-aware adapter and owned process journal.
  const adapter=createAdapter({enabled:true,env,spec:(mode,_env,ctx)=>schemaSpec(target,mode,ctx,base),execute:o=>{const p=path.join(dir,'processes');fs.mkdirSync(p,{recursive:true,mode:0o700});return ownedCapture(p)(o)}});
  const r=await runContinuation({dir,design:legacy.design,designSha256:legacy.designSha256,adapter,authorized:true,legacyCheck:legacy.check,processCheck:()=>noCodexRunning(env),signal:signal.signal});
  console.log(JSON.stringify({status:r.status,reason:r.reason,attempts:r.attempts,usage:r.usage,artifact:r.artifact},null,2));
  return {status:r.status==='PASS'?'PASS':r.status==='INTERRUPTED'?'INTERRUPTED':'FAIL',details:receiptDetails(r,dir)};
 }});
 }finally{journal?.close();process.off('SIGINT',stop);process.off('SIGTERM',stop)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('STOP: '+safeReason(e));process.exitCode=1});
