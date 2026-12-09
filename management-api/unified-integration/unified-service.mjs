// Release-local service composition, deterministic only. No live inference.
import path from 'node:path';
import {openReleaseController} from './release-controller.mjs';
import {startManagement,managementClient} from './management-interface.mjs';
import {openBridgeJournal,pollBridge} from './unified-remote-bridge.mjs';
export function stageData(state,source,pin){const c=openReleaseController(state);try{return c.stage(source,pin)}finally{c.close()}}
export async function startService({state,readToken,operateToken,scopes}){
 const c=openReleaseController(state);let api,journal,busy=false,closing=false;
 try{api=await startManagement({controller:c,readToken,operateToken,scopes});journal=openBridgeJournal(path.join(state,'bridge'));const client=managementClient(api.origin,operateToken);const health=await fetch(api.origin+'/v1/health',{headers:{Authorization:'Bearer '+readToken},redirect:'error',signal:AbortSignal.timeout(5000)});const h=await health.json();if(!health.ok||h.status!=='READY'||h.liveDispatchAllowed!==false)throw Error('health_failed');
 return {origin:api.origin,async poll({transport,target,permits,now}){if(busy||closing)throw Error('bridge_busy_or_closed');busy=true;try{return await pollBridge({transport,journal,client,target,permits,now})}finally{busy=false}},async close(){if(busy)throw Error('bridge_busy');if(closing)throw Error('already_closing');closing=true;await api.close();journal.close();c.close()}};
 }catch(e){try{await api?.close();journal?.close();c.close()}catch{throw Error('service_cleanup_uncertain')}throw e}
}
