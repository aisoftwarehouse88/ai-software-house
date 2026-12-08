// Read model only: never dispatch a job or call a model to obtain status.
const roles=Object.freeze({health_check:['Runtime check','Program'],fixture_build:['Fixture build','Program'],fixture_qa:['Fixture QA','Program'],codex_probe:['Codex smoke','AI'],codex_site:['Website content generation','AI'],site_render:['HTML generation','Program'],site_qa:['File integrity QA','Program'],pro_design:['UI/UX Designer · AGT-004','AI'],pro_develop:['Frontend Developer · AGT-005','AI'],pro_build:['Build approved design','Program'],pro_check:['Markup and integrity QA','Program'],pro_review:['Independent QA · AGT-010','AI']});
const terminal=new Set(['failed','cancelled','interrupted']);
export function describeProject(p,{recoveryRequired=null,codexEnabled=false,siteEnabled=false,professionalEnabled=false}={}){
 const jobs=p.jobs.filter(j=>j.revision===p.revision),byId=new Map(jobs.map(j=>[j.id,j]));
 const blocked=(j,seen=new Set())=>{
  if(terminal.has(j.status))return j.report?.reason||j.status;
  if(j.status!=='queued')return null;
  if(seen.has(j.id))return 'dependency_cycle';seen.add(j.id);
  if(p.approvedRevision!==p.revision)return 'scope_approval_required';
  if(recoveryRequired)return 'runner_reconciliation_required';
  if((j.action==='codex_probe'&&!codexEnabled)||(j.action==='codex_site'&&!siteEnabled)||(['pro_design','pro_develop','pro_review'].includes(j.action)&&!professionalEnabled))return 'model_execution_disabled';
  for(const id of j.dependencies){const dep=byId.get(id);if(!dep)return 'missing_dependency';const r=blocked(dep,new Set(seen));if(r)return `dependency_${dep.action}: ${r}`;}
  return null;
 };
 const tasks=jobs.map(j=>{const [label,executor]=roles[j.action]||[j.action,'Unknown'];const reason=blocked(j);return {id:j.id,action:j.action,label,executor,status:j.status==='queued'&&reason?'blocked':j.status,reason,attempt:j.attempt,usage:j.report?.usage??null};});
 const succeeded=tasks.filter(j=>j.status==='succeeded').length;
 const active=tasks.filter(j=>['running','cancel_requested'].includes(j.status));
 const blockers=tasks.filter(j=>j.reason).map(j=>({task:j.label,reason:j.reason}));
 const modelJobs=tasks.filter(j=>j.executor==='AI');const usage={input:0,cachedInput:0,output:0,total:0,unknownReceipts:0};
 for(const j of modelJobs){if(j.usage){for(const k of ['input','cachedInput','output','total'])usage[k]+=j.usage[k];}else if(j.attempt>0)usage.unknownReceipts++;}
 const stage=p.approvedRevision!==p.revision?'Scope approval':!tasks.length?'Ready to queue':blockers.length?'Blocked / failed':succeeded===tasks.length?'Execution complete — review pending':active.length?active.map(x=>x.label).join(', '):'Waiting for dependencies / runner';
 return {revision:p.revision,stage,total:tasks.length,succeeded,percent:tasks.length?Math.round(100*succeeded/tasks.length):null,active,blockers,tasks,modelJobs:modelJobs.length,modelAttempts:modelJobs.reduce((n,j)=>n+j.attempt,0),usage,actualCharges:null,accepted:false};
}
