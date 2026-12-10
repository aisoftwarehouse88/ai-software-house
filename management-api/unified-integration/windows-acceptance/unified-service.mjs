// Release-local trusted composition. This candidate does not enable live dispatch.
import path from 'node:path';
import {prepareLive,openLiveController} from './live-controller.mjs';
import {DatabaseSync} from 'node:sqlite';
import {openEvidenceProducer} from './evidence-producer.mjs';
import {exact,hex,key,validRequest,validPublicJob,publicJob,binding,digest} from './management-interface.mjs';
import {openReleaseController} from './release-controller.mjs';
import {startManagement} from './management-interface.mjs';
import {openBridgeJournal,pollBridge} from './unified-remote-bridge.mjs';
import {createExecutionGate,prepareWorkflow,openWorkflowHost} from './workflow-host.mjs';
export function stageData(state,source,pin){const c=openReleaseController(state);try{return c.stage(source,pin)}finally{c.close()}}
export async function startService({state,readToken,operateToken,scopes,evidenceConfig=null,workflowConfig=null,liveConfig=null}){
 if([workflowConfig,evidenceConfig,liveConfig].filter(x=>x!==null).length>1)throw Error('ambiguous_evidence_config');
 const prepared=workflowConfig===null?null:prepareWorkflow(workflowConfig,readToken,operateToken);
 const livePrepared=liveConfig===null?null:await prepareLive(liveConfig,readToken,operateToken);
 if(prepared)evidenceConfig=prepared.evidenceConfig;
 if(livePrepared)evidenceConfig=livePrepared.evidenceConfig;
 const gate=createExecutionGate(),c=openReleaseController(state);let api,journal,producer,host,live;
 try{
  let evidence=null;
  const dbPath=path.join(state,'release-control.sqlite');
  // Existing live workflow history cannot be silently bypassed using a fixture-only startup.
  const inspect=new DatabaseSync(dbPath,{readOnly:true});try{if(inspect.prepare("SELECT name FROM sqlite_master WHERE name='live_workflow_state'").get()&&inspect.prepare('SELECT project FROM live_workflow_state LIMIT 1').get()&&!livePrepared)throw Error('live_configuration_required')}finally{inspect.close()}

  if(evidenceConfig!==null){
   if(!exact(evidenceConfig,['token','plans','scopes'])||!hex(evidenceConfig.token)||evidenceConfig.token===readToken||evidenceConfig.token===operateToken||!Array.isArray(evidenceConfig.plans)||!Array.isArray(evidenceConfig.scopes)||!evidenceConfig.scopes.length||evidenceConfig.scopes.length>64||!evidenceConfig.scopes.every(x=>exact(x,['project','task'])&&key(x.project)&&key(x.task)&&evidenceConfig.plans.some(p=>p.project===x.project&&p.task===x.task)))throw Error('invalid_evidence_config');
   producer=openEvidenceProducer(path.join(state,'release-control.sqlite'),evidenceConfig.plans);
   evidence={token:evidenceConfig.token,scopes:evidenceConfig.scopes,summary:producer.summary};
  }
  if(prepared)host=openWorkflowHost({state,producer,prepared,gate});
  if(livePrepared)live=openLiveController({dbPath,producer,prepared:livePrepared});
  journal=openBridgeJournal(path.join(state,'bridge'));
  const allowed=new Set(scopes.map(x=>digest({project:x.project,action:x.action,release:x.release})));
  // Private in-process client; never uses or exports the operator bearer.
  const client=async(action,x)=>{
   if(gate.state()!=='bridge'||!validRequest(x)||!allowed.has(digest({project:x.project,action:x.action,release:x.release}))||!['status','create','run'].includes(action))throw Error('bridge_scope_denied');
   if(action!=='status'&&!journal.get(x.id))throw Error('bridge_envelope_required');
   let j; if(action==='create')j=c.createPinned(x);else{try{j=c.status(x.id,x.project)}catch(e){if(action==='status'&&e.message==='unknown_job')return null;throw e}if(j.binding!==binding(x))throw Error('job_binding_mismatch');if(action==='run')j=c.run(x.id,x.project)}
   const out=publicJob(c.status(j.id,j.project));if(!validPublicJob(out,x))throw Error('bridge_receipt_invalid');return out;
  };
  api=await startManagement({controller:c,readToken,operateToken,scopes,evidence,workflow:host?{status:host.status}:live?{status:(p,t)=>gate.state()==='workflow'?{project:p,task:t,mode:'fixture',state:'BUSY',actualModelCalls:0}:live.status(p,t)}:null,mutationAllowed:x=>gate.legacyMutationAllowed()&&!journal.get(x.id)&&(!live||live.safeForLegacy())});
  const health=await fetch(api.origin+'/v1/health',{headers:{Authorization:'Bearer '+readToken},redirect:'error',signal:AbortSignal.timeout(5000)});const h=await health.json();if(!health.ok||h.status!=='READY'||h.liveDispatchAllowed!==false)throw Error('health_failed');
  const facade=producer?Object.fromEntries(((host||live)?['summary']:['summary','candidate','patch','recordCheck','recordReview']).map(k=>[k,(...args)=>{gate.assertReadable();return producer[k](...args)}])):null;
  return {origin:api.origin,evidence:facade,workflow:host?Object.freeze({status:host.status,advance:host.advance,run:host.run}):null,liveWorkflow:live?Object.freeze({status:(p,t)=>{gate.assertReadable();return live.status(p,t)},approvePhase:p=>{gate.assertReadable();return live.approvePhase(p)},recoverCompletion:(p,t)=>gate.execute('workflow',()=>live.recoverCompletion(p,t)),advance:(p,t,phase,opts)=>gate.execute('workflow',()=>live.advance(p,t,phase,opts)),run:(p,t,phase,opts)=>gate.execute('workflow',()=>live.run(p,t,phase,opts))}):null,poll:({transport,target,permits,now})=>gate.execute('bridge',()=>{if(live&&!live.safeForLegacy())throw Error('live_workflow_unreconciled');return pollBridge({transport,journal,client,target,permits,now})}),async close(){gate.beginClose();await api.close();host?.close();live?.close();journal.close();producer?.close();c.close()}};
 }catch(e){try{gate.beginClose();await api?.close();host?.close();live?.close();journal?.close();producer?.close();c.close()}catch{throw Error('service_cleanup_uncertain')}throw e}
}
