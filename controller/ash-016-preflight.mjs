// ASH-016 read-only prototype. No execution, dispatch or authorization capability.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const briefFields = ['project_name','business_objective','confirmed_requirements','requirement_changes','recommended_scope','deferred_features','design_requirements','required_assets','budget_myr','timeline','open_questions','acceptance_criteria','scope_approved','ready_for_development','next_action'];
const planFields = ['project_name','revised_architecture','task_breakdown','workforce_model_strategy','deterministic_tasks','independent_qa_plan','design_quality_gate','seo_aeo_geo_assessment','budget_assessment','risks','cto_escalation_conditions','open_questions','scope_approved','development_authorized','dispatch_allowed','next_action'];
const briefFlags = ['scope_approved','ready_for_development'];
const planFlags = ['scope_approved','development_authorized','dispatch_allowed'];
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonempty = v => typeof v === 'string' && v.trim().length > 0;
const strings = v => Array.isArray(v) && v.every(nonempty);
const own = (o,k) => Object.hasOwn(o,k);
function inspect(brief,plan) {
  const errors=[], externalDependencies=[], taskIds=[], graph=new Map();
  function shape(o,fields,flags,label) {
    if (!isObj(o)) { errors.push(`${label}: expected object`); return false; }
    for (const k of fields) if (!own(o,k) || o[k] === null) errors.push(`${label}: missing/null ${k}`);
    for (const k of flags) if (o[k] !== false) errors.push(`${label}: ${k} must be boolean false; model cannot authorize execution`);
    return true;
  }
  const b=shape(brief,briefFields,briefFlags,'brief'), p=shape(plan,planFields,planFlags,'plan');
  if (b && (!isObj(brief.project_name) || !nonempty(brief.project_name.value))) errors.push('brief: invalid project name');
  if (b && (!isObj(brief.budget_myr) || brief.budget_myr.currency!=='MYR' || !Number.isFinite(brief.budget_myr.maximum) || brief.budget_myr.maximum<=0)) errors.push('brief: invalid budget');
  if (b) for (const k of ['confirmed_requirements','requirement_changes','recommended_scope','deferred_features','design_requirements','required_assets','open_questions','acceptance_criteria']) if (!Array.isArray(brief[k])) errors.push(`brief: ${k} must be array`);
  if (b && p && brief.project_name?.value!==plan.project_name) errors.push('project name mismatch');
  if (p) {
    if (!nonempty(plan.project_name)) errors.push('plan: invalid project name');
    for (const k of ['revised_architecture','workforce_model_strategy','independent_qa_plan','seo_aeo_geo_assessment','budget_assessment']) if (!isObj(plan[k])) errors.push(`plan: ${k} must be object`);
    for (const k of ['deterministic_tasks','design_quality_gate','risks','cto_escalation_conditions','open_questions']) if (!Array.isArray(plan[k])) errors.push(`plan: ${k} must be array`);
    if (!Array.isArray(plan.task_breakdown)||!plan.task_breakdown.length) errors.push('plan: tasks required');
    else {
      for (const t of plan.task_breakdown) {
        if (!isObj(t)||!nonempty(t.id)||!/^FS-\d+$/.test(t.id)) {errors.push('invalid task ID');continue;}
        if (graph.has(t.id)) {errors.push(`duplicate task ${t.id}`);continue;}
        taskIds.push(t.id);graph.set(t.id,[]);
        for (const k of ['purpose','role','proposed_model_capability','reasoning_effort','effort_estimate']) if (!nonempty(t[k])) errors.push(`${t.id}: invalid ${k}`);
        if (!strings(t.dependencies)) errors.push(`${t.id}: invalid dependencies`);
        if (!strings(t.acceptance_criteria)||!t.acceptance_criteria.length) errors.push(`${t.id}: missing acceptance criteria`);
      }
      for (const t of plan.task_breakdown) if (isObj(t)&&graph.has(t.id)&&strings(t.dependencies)) for(const dep of t.dependencies) {
        if(graph.has(dep)) graph.get(t.id).push(dep);
        else if (/^FS-\d+$/.test(dep)) errors.push(`${t.id}: unknown task ${dep}`);
        else externalDependencies.push({task_id:t.id,description:dep,status:'UNVERIFIED'});
      }
      const visiting=new Set(), visited=new Set();
      function visit(id) { if(visiting.has(id)){errors.push(`dependency cycle: ${id}`);return;} if(visited.has(id))return;visiting.add(id);for(const dep of graph.get(id))visit(dep);visiting.delete(id);visited.add(id); }
      for(const id of graph.keys())visit(id);
    }
  }
  return { prototype:'ASH-016-PREFLIGHT-01', validation:errors.length?'FAIL':'PASS_BASIC', errors, task_ids:taskIds, external_dependencies:externalDependencies, open_questions:Array.isArray(plan?.open_questions)?plan.open_questions.length:null, client_budget_myr:brief?.budget_myr?.maximum??null, decision:'BLOCKED', dispatch_allowed:false, blockers:['No independently verified Founder authorization','Prototype has no execution or dispatch capability','Full nested schema, capability registry, budget enforcement and quality gates not implemented'], model_calls:0 };
}
function readJson(path) {const bytes=readFileSync(path);return {data:JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),sha256:createHash('sha256').update(bytes).digest('hex')};}
function selfTest(brief,plan) {
  const tests=[];
  function test(name,fn){fn();tests.push(name);}
  const clone=structuredClone;
  test('actual draft passes basic structure and is blocked',()=>{const r=inspect(brief,plan);assert.equal(r.validation,'PASS_BASIC');assert.equal(r.dispatch_allowed,false);});
  for(const k of planFlags) test(`reject model ${k}=true`,()=>{let p=clone(plan);p[k]=true;assert.equal(inspect(brief,p).validation,'FAIL');assert.equal(inspect(brief,p).dispatch_allowed,false);});
  for(const k of briefFlags) test(`reject brief ${k}=true`,()=>{let b=clone(brief);b[k]=true;assert.equal(inspect(b,plan).validation,'FAIL');});
  test('reject string false',()=>{let p=clone(plan);p.dispatch_allowed='false';assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject missing approval flag',()=>{let p=clone(plan);delete p.scope_approved;assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject project mismatch',()=>{let p=clone(plan);p.project_name='Other client';assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject duplicate task',()=>{let p=clone(plan);p.task_breakdown.push(clone(p.task_breakdown[0]));assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject unknown task dependency',()=>{let p=clone(plan);p.task_breakdown[0].dependencies.push('FS-999');assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject cyclic task dependency',()=>{let p=clone(plan);p.task_breakdown[0].dependencies.push(p.task_breakdown[0].id);assert.equal(inspect(brief,p).validation,'FAIL');});
  test('reject non-object plan',()=>assert.equal(inspect(brief,null).validation,'FAIL'));
  return tests;
}
try {
  const [briefPath,planPath]=process.argv.slice(2);
  if(!briefPath||!planPath)throw new Error('Usage: node ash-016-preflight.mjs <brief.json> <plan.json>');
  const b=readJson(briefPath),p=readJson(planPath);
  const result=inspect(b.data,p.data);
  result.input_sha256={brief:b.sha256,plan:p.sha256};
  if(result.validation==='PASS_BASIC'){const tests=selfTest(b.data,p.data);result.self_tests={passed:tests.length,failed:0,tests};}
  console.log(JSON.stringify(result,null,2));
  if(result.validation==='FAIL')process.exitCode=1;
} catch(e){console.log(JSON.stringify({validation:'FAIL',decision:'BLOCKED',dispatch_allowed:false,error:e.message},null,2));process.exitCode=1;}
