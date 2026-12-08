// Fixed fixture-only launcher. No real inference, remote commands, auto-update or live permit.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {stage,verifyStaged,activateFixture,resolveFixture,legacyEvidence,checkPayload} from './staged-release.mjs';
import {githubAPI,openJournal,listen} from './remote-v2.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const simple=s=>typeof s==='string'&&/^[a-z0-9_]{1,100}$/.test(s)?s:'local_or_network_error';
const envSafe=env=>Object.fromEntries(Object.entries(env).filter(([k])=>/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|LANG|LC_.*)$/i.test(k)));
export async function prepare({legacyRoot,source,expectedManifest,readLegacy=legacyEvidence,execute=spawnSync}){
 const state=path.join(legacyRoot,'runner-managed','state'),active=path.join(state,'active-fixture.json');
 if(!fs.existsSync(active)){
  if(fs.existsSync(path.join(state,expectedManifest+'.staged.json'))||fs.existsSync(path.join(legacyRoot,'runner-managed','releases',expectedManifest)))throw Error('partial_migration_requires_diagnosis');
  stage({legacyRoot,source,expectedManifest,readLegacy});
  await verifyStaged({legacyRoot,expectedManifest,readLegacy,runCheck:async dest=>{
   const dir=path.join(legacyRoot,'runner-managed','fixture-check-'+expectedManifest);
   const r=execute(process.execPath,[path.join(dest,'fixture-release-check.mjs'),dir],{cwd:dest,env:envSafe(process.env),encoding:'utf8',timeout:120000,maxBuffer:200000,windowsHide:true,shell:false});
   if(r.error||r.status!==0)throw Error('fixture_subprocess_failed');
   const report=JSON.parse(r.stdout),file=path.join(dir,'fixture-preview.html');
   if(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink()||sha(fs.readFileSync(file))!==report.artifact?.sha256)throw Error('fixture_artifact_mismatch');
   return report;
  }});
  activateFixture({legacyRoot,expectedManifest,readLegacy});
 }
 const dest=resolveFixture({legacyRoot,expectedManifest,readLegacy});
 const result=()=>{
  resolveFixture({legacyRoot,expectedManifest,readLegacy});
  const receipt=read(path.join(state,expectedManifest+'.verified.json')),dir=path.join(legacyRoot,'runner-managed','fixture-check-'+expectedManifest);
  const r=read(path.join(dir,'integration-result.json')),f=path.join(dir,'fixture-preview.html');
  if(!fs.lstatSync(f).isFile()||fs.lstatSync(f).isSymbolicLink()||r.status!=='PASS'||r.mode!=='synthetic_fixture_only'||r.actualModelCalls!==0||r.jobs?.length!==5||!r.jobs.every(j=>j.status==='succeeded')||r.artifact?.sha256!==receipt.artifactSha256||sha(fs.readFileSync(f))!==receipt.artifactSha256)throw Error('fixture_receipt_mismatch');
  const old=readLegacy(legacyRoot);if(old.knownUsage.total!==43670||old.knownUsage.unknownReceipts!==1||old.previousRecoveryReserved!==true||old.liveDispatchAllowed!==false)throw Error('legacy_budget_mismatch');
  return {fixtureJobs:5,modelCalls:0,legacyKnownTokens:43670,legacyUnknownReceipts:1,artifactSha256:receipt.artifactSha256,liveDispatchAllowed:false};
 };
 result();return {dest,result};
}
export async function main(){
 const bootstrap=path.dirname(fileURLToPath(import.meta.url));const legacyRoot=path.dirname(bootstrap),source=path.join(bootstrap,'payload');
 const token=process.env.ASH_BRIDGE_TOKEN;delete process.env.ASH_BRIDGE_TOKEN;delete process.env.ASH_REMOTE_LIVE_OPT_IN;
 const expectedManifest=process.env.ASH_RELEASE_PIN;delete process.env.ASH_RELEASE_PIN;
 if(process.platform!=='win32'||Number(process.versions.node.split('.')[0])<22)throw Error('windows_node22_required');
 if(!/^[a-f0-9]{64}$/.test(expectedManifest??''))throw Error('missing_pin');
 const signal=new AbortController();const stop=()=>signal.abort();process.on('SIGINT',stop);process.on('SIGTERM',stop);
 let journal;try{
  const api=githubAPI(token,3);await api.verify();checkPayload(source,expectedManifest);
  const p=await prepare({legacyRoot,source,expectedManifest});
  journal=openJournal(path.join(legacyRoot,'runner-managed','remote-v2-state'));
  console.log('UNIFIED RUNNER READY — fixture only. Model calls disabled. Release: '+expectedManifest+'; Ctrl+C stops.');
  await listen({api,journal,release:expectedManifest,signal:signal.signal,execute:async action=>{
   p.result();if(action==='health_check')return {platform:process.platform,node_major:Number(process.versions.node.split('.')[0]),modelCalls:0};
   if(action==='migration_check')return p.result();throw Error('action_denied');
  }});
 }finally{journal?.close();process.off('SIGINT',stop);process.off('SIGTERM',stop)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('STOP: '+simple(e.message));process.exitCode=1});
