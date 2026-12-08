import {spawn} from 'node:child_process';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {inspectTrace} from './codex-contract.mjs';
import {SITE_PROMPT,inspectSiteTrace} from './site-spec.mjs';
import {PRO_MODELS,inspectRoleTrace} from './professional-validation-v2.mjs';
import {MODEL,nativeSpec,resolveWindowsTarget} from './native-transport-v2.mjs';
// One fixed smoke task. No arbitrary model prompts, shell strings, paid fallback, or raw logs.
export {MODEL};
const badEnv=/^(OPENAI_(API_KEY|BASE_URL|API_BASE|ORG_ID|PROJECT_ID)|CODEX_(API_KEY|ACCESS_TOKEN|HOME)|AZURE_OPENAI_.*|ANTHROPIC_API_KEY)$/i;
export function checkEnvironment(env){return !Object.entries(env).some(([k,v])=>badEnv.test(k)&&v);}
export function minimalEnv(env){const keep=/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|USERNAME|USER|LOGNAME|LANG|LC_.*|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS)$/i;return Object.fromEntries(Object.entries(env).filter(([k])=>keep.test(k)));}
// Diagnostic metadata is allowlisted. Never expose raw subprocess output, paths, auth cache or environment values.
export function preflightSummary(r,expected){const out=r.stdout||'',err=r.stderr||'';return {exitCode:Number.isInteger(r.code)?r.code:null,uncertain:r.uncertain===true,stdoutChars:out.length,stderrChars:err.length,exactExpected:r.code===0&&!r.uncertain&&out.trim()===expected,clixml:/#< CLIXML/i.test(err),commandNotFound:/CommandNotFoundException|not recognized as the name|cannot find the (?:file|path)/i.test(out+'\n'+err),executionPolicy:/PSSecurityException|running scripts is disabled|not digitally signed/i.test(out+'\n'+err)};}
// A timeout/abort/overflow is uncertain: Windows descendants are NOT proven stopped.
// Never retry such a model job automatically or report success from a partial trace.
export function capture({command,args,cwd,env,timeoutMs=60000,signal,maxBytes=200000,stdin}){return new Promise(resolve=>{let out=[],err=[],bytes=0,reason=null,done=false,timer,grace;let child;const finish=x=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(grace);signal?.removeEventListener('abort',abort);resolve(x)};const stop=r=>{if(reason||done)return;reason=r;try{child?.kill()}catch{}grace=setTimeout(()=>{child?.stdout?.destroy();child?.stderr?.destroy();child?.unref();finish({uncertain:true,reason:r})},1500);};const abort=()=>stop('cancelled_or_lease_lost');if(signal?.aborted)return finish({uncertain:false,reason:'aborted_before_spawn'});try{child=spawn(command,args,{cwd,env,shell:false,windowsHide:true,stdio:[stdin===undefined?'ignore':'pipe','pipe','pipe']})}catch{return finish({uncertain:false,reason:'spawn_failed'})}if(stdin!==undefined){child.stdin.on('error',()=>stop('stdin_delivery_failed'));child.stdin.end(stdin,'utf8');}const collect=(list,b)=>{bytes+=b.length;if(bytes>maxBytes){stop('output_limit');return}if(!reason)list.push(b)};child.stdout.on('data',b=>collect(out,b));child.stderr.on('data',b=>collect(err,b));child.on('error',()=>finish({uncertain:!!child.pid,reason:'spawn_failed'}));child.on('close',(code,sig)=>finish(reason?{uncertain:true,reason}:{code,sig,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8'),uncertain:!!sig}));timer=setTimeout(()=>stop('timeout'),timeoutMs);signal?.addEventListener('abort',abort,{once:true});});}
export function inspectProbeResult(r){if(r.uncertain)return {status:'INTERRUPTED',reason:r.reason||'process_uncertain',usage:null};const combined=(r.stdout||'')+'\n'+(r.stderr||'');if(/rate.limit|usage limit|quota|insufficient.credits|out of credits|credit balance/i.test(combined))return {status:'BLOCKED',reason:'quota_or_credit_limit',usage:null};if(/approval|ask a human/i.test(r.stderr||'')){let usage=null;try{usage=inspectTrace(r.stdout).usage}catch{}return {status:'BLOCKED',reason:'approval_configuration_warning',usage};}if(r.code!==0){const reason=r.reason||(/unexpected argument|unrecognized option|invalid value|error parsing|invalid configuration|failed to parse/i.test(combined)?'cli_arguments_or_config_rejected':/not logged in|authentication failed|unauthorized/i.test(combined)?'cli_authentication_failed':'nonzero_exit');return {status:'FAILED',reason,usage:null};}try{const x=inspectTrace(r.stdout);if(x.status!=='PASS_TRACE_ONLY')return {status:'FAILED',reason:'trace_not_verified',usage:null};return {status:'PASS',reason:'fixed_response_verified',usage:x.usage};}catch{return {status:'FAILED',reason:'invalid_trace',usage:null}}}
export function createAdapter({enabled=false,env=process.env,spec,execute=capture,resolve=resolveWindowsTarget}={}){
 let target;const commandSpec=(mode,env,ctx,cwd)=>spec?spec(mode,env,ctx):(target??=resolve(minimalEnv(env),{cwd}),nativeSpec(target,mode,ctx));
 async function preflight({signal,cwd}={}){
  if(!checkEnvironment(env))return {status:'BLOCKED',reason:'alternate_credentials_or_endpoint_detected'};
  const work=cwd||fs.mkdtempSync(path.join(os.tmpdir(),'ash-codex-preflight-'));const safeEnv=minimalEnv(env);
  try{
   const call=async mode=>execute({...commandSpec(mode,env,{},work),cwd:work,env:safeEnv,timeoutMs:10000,signal});
   const v=preflightSummary(await call('version'),'codex-cli 0.174.0');
   if(!v.exactExpected)return {status:v.uncertain?'INTERRUPTED':'BLOCKED',reason:'cli_version_not_verified',version:v};
   const lr=await call('login');const l=preflightSummary({...lr,stdout:[lr.stdout,lr.stderr].map(x=>(x||'').trim()).filter(Boolean).join('\n')},'Logged in using ChatGPT');
   if(!l.exactExpected)return {status:l.uncertain?'INTERRUPTED':'BLOCKED',reason:'chatgpt_login_not_verified',version:v,login:l};
   return {status:'PASS',reason:'pinned_version_and_chatgpt_verified',version:v,login:l};
  }catch{return {status:'BLOCKED',reason:'preflight_adapter_error'};}
 }
 async function invoke({signal,mode='probe',ctx={}}={}){
  if(!enabled)return {status:'BLOCKED',reason:'local_opt_in_required',usage:null};
  if(!checkEnvironment(env))return {status:'BLOCKED',reason:'alternate_credentials_or_endpoint_detected',usage:null};
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'ash-codex-probe-'));let launched=false;
  try{const ready=await preflight({signal,cwd});if(ready.status!=='PASS')return {status:ready.status,reason:ready.reason,usage:null};
   if(signal?.aborted)return {status:'INTERRUPTED',reason:'lease_lost',usage:null};
   const command=commandSpec(mode,env,ctx,cwd);launched=true;const r=await execute({...command,cwd,env:minimalEnv(env),timeoutMs:PRO_MODELS.includes(mode)?180000:60000,signal});if(mode==='probe')return inspectProbeResult(r);if(r.uncertain||r.code!==0||/rate.limit|usage limit|quota|credit|approval|ask a human/i.test(r.stderr||'')){const result=inspectProbeResult(r);let usage=result.usage;if(!r.uncertain&&PRO_MODELS.includes(mode)){try{usage=inspectRoleTrace(r.stdout,mode,ctx).usage}catch(e){usage=e.usage??usage}}return {...result,usage,spec:null};}if(PRO_MODELS.includes(mode)){try{const x=inspectRoleTrace(r.stdout,mode,ctx);const revise=mode==='pro_review'&&x.spec.verdict==='REVISE';return {status:revise?'FAILED':'PASS',reason:revise?'quality_gate_revise':'role_output_verified',usage:x.usage,spec:x.spec}}catch(e){return {status:'FAILED',reason:e.validationReason?'role_output_'+e.validationReason:'role_output_invalid',usage:e.usage??null,spec:null}}}try{const x=inspectSiteTrace(r.stdout);return {status:'PASS',reason:'site_spec_verified',usage:x.usage,spec:x.spec}}catch(e){return {status:'FAILED',reason:'site_spec_or_trace_invalid',usage:e.usage??null,spec:null}};
  }catch{return {status:launched?'INTERRUPTED':'BLOCKED',reason:'adapter_error',usage:null}} // Keep isolated workspace on uncertain exit.
 }
 return {preflight,probe:({signal}={})=>invoke({signal,mode:'probe'}),site:({signal}={})=>invoke({signal,mode:'site'}),role:(mode,ctx,{signal}={})=>{if(!PRO_MODELS.includes(mode))throw Error('invalid_role');return invoke({signal,mode,ctx})}};
}
