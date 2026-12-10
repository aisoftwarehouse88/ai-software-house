// Trusted in-process composition for the existing Unified Runner. Fixture only.
import path from 'node:path';
import {intakeConfig,openProjectWorkflow} from './project-workflow.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
export function createExecutionGate(){
 let active=null,closing=false;
 return Object.freeze({
  state:()=>closing?'closing':active??'idle',
  // A bridge needs its own legacy loopback writes; workflow steps do not.
  legacyMutationAllowed:()=>!closing&&active!=='workflow',
  async execute(kind,fn){
   check(['workflow','bridge'].includes(kind)&&typeof fn==='function','invalid_operation');
   check(!closing&&active===null,'service_busy_or_closed');active=kind;
   try{return await fn()}finally{active=null}
  },
  assertReadable(){check(!closing&&active===null,'service_busy_or_closed')},
  beginClose(){check(!closing&&active===null,'service_busy_or_closed');closing=true}
 });
}
export function prepareWorkflow(config,readToken,operateToken){
 check(exact(config,['token','requests'])&&config.token!==readToken&&config.token!==operateToken,'invalid_workflow_config');
 const requests=structuredClone(config.requests), prepared=intakeConfig(requests,config.token);
 return {requests,evidenceConfig:prepared.evidenceConfig};
}
export function openWorkflowHost({state,producer,prepared,gate}){
 check(path.isAbsolute(state)&&producer&&prepared&&gate,'invalid_workflow_host');
 const workflow=openProjectWorkflow({dbPath:path.join(state,'release-control.sqlite'),producer,requests:prepared.requests});
 const allowed=new Set(prepared.evidenceConfig.scopes.map(x=>x.project+'/'+x.task));
 let closed=false;
 function scope(p,t){check(!closed&&typeof p==='string'&&typeof t==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(p)&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(t)&&allowed.has(p+'/'+t),'workflow_scope_denied')}
 function status(p,t){scope(p,t);if(gate.state()==='workflow')return {project:p,task:t,mode:'fixture',state:'BUSY',actualModelCalls:0,websiteDelivered:false,deploymentAuthorized:false};gate.assertReadable();return workflow.status(p,t)}
 function dispatch(method,p,t,adapter){scope(p,t);check(adapter&&adapter.mode==='fixture'&&typeof adapter.develop==='function'&&typeof adapter.review==='function','fixture_adapter_required');return gate.execute('workflow',()=>workflow[method](p,t,adapter))}
 return Object.freeze({status,advance:(p,t,a)=>dispatch('advance',p,t,a),run:(p,t,a)=>dispatch('run',p,t,a),close(){check(!closed&&gate.state()==='closing','workflow_close_requires_service');workflow.close();closed=true}});
}
