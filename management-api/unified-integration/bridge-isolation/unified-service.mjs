// Release-local trusted composition. This candidate does not enable live dispatch.
import path from 'node:path';
import {openEvidenceProducer} from './evidence-producer.mjs';
import {exact,hex,key,validRequest,validPublicJob,publicJob,binding,digest} from './management-interface.mjs';
import {openReleaseController} from './release-controller.mjs';
import {startManagement} from './management-interface.mjs';
import {openBridgeJournal,pollBridge} from './unified-remote-bridge.mjs';
import {createExecutionGate,prepareWorkflow,openWorkflowHost} from './workflow-host.mjs';
export function stageData(state,source,pin){const c=openReleaseController(state);try{return c.stage(source,pin)}finally{c.close()}}
export async function startService({state,readToken,operateToken,scopes,evidenceConfig=null,workflowConfig=null}){
 if(workflowConfig!==null&&evidenceConfig!==null)throw Error('ambiguous_evidence_config');
 const prepared=workflowConfig===null?null:prepareWorkflow(workflowConfig,readToken,operateToken);
 if(prepared)evidenceConfig=prepared.evidenceConfig;
 const gate=createExecutionGate(),c=openReleaseController(state);let api,journal,producer,host;
 try{
  let evidence=null;
  if(evidenceConfig!==null){
   if(!exact(evidenceConfig,['token','plans','scopes'])||!hex(evidenceConfig.token)||evidenceConfig.token===readToken||evidenceConfig.token===operateToken||!Array.isArray(evidenceConfig.plans)||!Array.isArray(evidenceConfig.scopes)||!evidenceConfig.scopes.length||evidenceConfig.scopes.length>64||!evidenceConfig.scopes.every(x=>exact(x,['project','task'])&&key(x.project)&&key(x.task)&&evidenceConfig.plans.some(p=>p.project===x.project&&p.task===x.task)))throw Error('invalid_evidence_config');
   producer=openEvidenceProducer(path.join(state,'release-control.sqlite'),evidenceConfig.plans);
   evidence={token:evidenceConfig.token,scopes:evidenceConfig.scopes,summary:producer.summary};
  }
  if(prepared)host=openWorkflowHost({state,producer,prepared,gate});
  journal=openBridgeJournal(path.join(state,'bridge'));
  const allowed=new Set(scopes.map(x=>digest({project:x.project,action:x.action,release:x.release})));
  // Private in-process client; never uses or exports the operator bearer.
  const client=async(action,x)=>{
   if(gate.state()!=='bridge'||!validRequest(x)||!allowed.has(digest({project:x.project,action:x.action,release:x.release}))||!['status','create','run'].includes(action))throw Error('bridge_scope_denied');
   if(action!=='status'&&!journal.get(x.id))throw Error('bridge_envelope_required');
   let j; if(action==='create')j=c.createPinned(x);else{try{j=c.status(x.id,x.project)}catch(e){if(action==='status'&&e.message==='unknown_job')return null;throw e}if(j.binding!==binding(x))throw Error('job_binding_mismatch');if(action==='run')j=c.run(x.id,x.project)}
   const out=publicJob(c.status(j.id,j.project));if(!validPublicJob(out,x))throw Error('bridge_receipt_invalid');return out;
  };
  api=await startManagement({controller:c,readToken,operateToken,scopes,evidence,workflow:host?{status:host.status}:null,mutationAllowed:x=>gate.legacyMutationAllowed()&&!journal.get(x.id)});
  const health=await fetch(api.origin+'/v1/health',{headers:{Authorization:'Bearer '+readToken},redirect:'error',signal:AbortSignal.timeout(5000)});const h=await health.json();if(!health.ok||h.status!=='READY'||h.liveDispatchAllowed!==false)throw Error('health_failed');
  const facade=producer?Object.fromEntries((host?['summary']:['summary','candidate','patch','recordCheck','recordReview']).map(k=>[k,(...args)=>{gate.assertReadable();return producer[k](...args)}])):null;
  return {origin:api.origin,evidence:facade,workflow:host?Object.freeze({status:host.status,advance:host.advance,run:host.run}):null,poll:({transport,target,permits,now})=>gate.execute('bridge',()=>pollBridge({transport,journal,client,target,permits,now})),async close(){gate.beginClose();await api.close();host?.close();journal.close();producer?.close();c.close()}};
 }catch(e){try{gate.beginClose();await api?.close();host?.close();journal?.close();producer?.close();c.close()}catch{throw Error('service_cleanup_uncertain')}throw e}
}
