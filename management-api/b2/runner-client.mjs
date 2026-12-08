// One pass, local loopback only. No arbitrary command or AI engine.
export async function runOnce({base,token}){
 if(!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(base))throw Error('loopback_required');
 const post=async(path,body)=>{const r=await fetch(base+'/v1/runner/'+path,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('runner_http_'+r.status);return r.json();};
 const {job}=await post('claim',{});if(!job)return {status:'idle'};
 const {id,projectId,leaseId,attempt,action}=job;const lease={jobId:id,projectId,leaseId,attempt};
 if(action!=='health_check')throw Error('action_denied');
 const h=await post('heartbeat',lease);const outcome=h.cancel?'CANCELLED':typeof process.versions.node==='string'?'PASS':'FAIL';
 const result=await post('result',{...lease,outcome});return {status:result.status,jobId:id};
}
