import {spawn} from 'node:child_process';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {inspectTrace} from './codex-contract.mjs';
import {SITE_PROMPT,inspectSiteTrace} from './site-spec.mjs';
import {PRO_MODELS,rolePrompt,inspectRoleTrace} from './professional.mjs';
// One fixed smoke task. No arbitrary model prompts, shell strings, paid fallback, or raw logs.
export const MODEL='gpt-6.2-sol';
const FLAGS=['-a','never','-c','approval_policy="never"','exec','--json','--sandbox','read-only','--ignore-user-config','--skip-git-repo-check','--ephemeral','-c','forced_login_method="chatgpt"','-c','model_provider="openai"','-m',MODEL,'Do not read files, use tools or modify anything. Reply only ASH_CODEX_OK.'];
const badEnv=/^(OPENAI_(API_KEY|BASE_URL|API_BASE|ORG_ID|PROJECT_ID)|CODEX_(API_KEY|ACCESS_TOKEN|HOME)|AZURE_OPENAI_.*|ANTHROPIC_API_KEY)$/i;
export function checkEnvironment(env){return !Object.entries(env).some(([k,v])=>badEnv.test(k)&&v);}
function minimalEnv(env){const keep=/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|USERNAME|USER|LOGNAME|LANG|LC_.*|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS)$/i;return Object.fromEntries(Object.entries(env).filter(([k])=>keep.test(k)));}
// Use the single-command selection proven by the Founder diagnostic. Do not bypass execution policy.
export function windowsScript(mode,ctx={}){
 const argv=mode==='version'?['--version']:mode==='login'?['login','status']:mode==='probe'?FLAGS:mode==='site'?[...FLAGS.slice(0,-1),SITE_PROMPT]:PRO_MODELS.includes(mode)?[...FLAGS.slice(0,-1),rolePrompt(mode,ctx)]:null;
 if(!argv)throw Error('invalid_mode');
 const quoted=argv.map(s=>"'"+s.replaceAll("'","''")+"'").join(' ');
 const select="$ErrorActionPreference='Stop'; $c=Get-Command codex -ErrorAction Stop | Select-Object -First 1; if($c.CommandType -notin @('Application','ExternalScript') -or -not $c.Source) { exit 42 }; ";
 // Windows PowerShell 5.1 may serialize native stderr as CLIXML. Capture the login message in the success stream,
 // without suppressing errors or interpreting arbitrary XML. Accept only a single exact line after successful exit.
 if(mode==='login')return select+"$ErrorActionPreference='Continue'; $global:LASTEXITCODE=99; $lines=@(& $c.Source "+quoted+" 2>&1); $rc=$LASTEXITCODE; foreach($line in $lines){ [Console]::WriteLine([string]$line) }; exit $rc";
 if(mode==='version')return select+"$global:LASTEXITCODE=99; & $c.Source "+quoted+"; exit $LASTEXITCODE";
 return select+"$OutputEncoding=[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $ErrorActionPreference='Continue'; $global:LASTEXITCODE=99; & $c.Source "+quoted+"; exit $LASTEXITCODE";
}
export function windowsSpec(mode,env,ctx={}){if(process.platform!=='win32')throw Error('windows_only');const root=Object.entries(env).find(([k])=>k.toLowerCase()==='systemroot')?.[1];if(!root||!path.isAbsolute(root))throw Error('windows_root_missing');const command=path.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');const encoded=Buffer.from(windowsScript(mode,ctx),'utf16le').toString('base64');if(encoded.length>27000)throw Error('windows_command_limit');return {command,args:['-NoProfile','-NonInteractive','-EncodedCommand',encoded]};}
// Diagnostic metadata is allowlisted. Never expose raw subprocess output, paths, auth cache or environment values.
export function preflightSummary(r,expected){const out=r.stdout||'',err=r.stderr||'';return {exitCode:Number.isInteger(r.code)?r.code:null,uncertain:r.uncertain===true,stdoutChars:out.length,stderrChars:err.length,exactExpected:r.code===0&&!r.uncertain&&out.trim()===expected,clixml:/#< CLIXML/i.test(err),commandNotFound:/CommandNotFoundException|not recognized as the name|cannot find the (?:file|path)/i.test(out+'\n'+err),executionPolicy:/PSSecurityException|running scripts is disabled|not digitally signed/i.test(out+'\n'+err)};}
// A timeout/abort/overflow is uncertain: Windows descendants are NOT proven stopped.
// Never retry such a model job automatically or report success from a partial trace.
export function capture({command,args,cwd,env,timeoutMs=60000,signal,maxBytes=200000}){return new Promise(resolve=>{let out=[],err=[],bytes=0,reason=null,done=false,timer,grace;let child;const finish=x=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(grace);signal?.removeEventListener('abort',abort);resolve(x)};const stop=r=>{if(reason||done)return;reason=r;try{child?.kill()}catch{}grace=setTimeout(()=>{child?.stdout?.destroy();child?.stderr?.destroy();child?.unref();finish({uncertain:true,reason:r})},1500);};const abort=()=>stop('cancelled_or_lease_lost');if(signal?.aborted)return finish({uncertain:false,reason:'aborted_before_spawn'});try{child=spawn(command,args,{cwd,env,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']})}catch{return finish({uncertain:false,reason:'spawn_failed'})}const collect=(list,b)=>{bytes+=b.length;if(bytes>maxBytes){stop('output_limit');return}if(!reason)list.push(b)};child.stdout.on('data',b=>collect(out,b));child.stderr.on('data',b=>collect(err,b));child.on('error',()=>finish({uncertain:!!child.pid,reason:'spawn_failed'}));child.on('close',(code,sig)=>finish(reason?{uncertain:true,reason}:{code,sig,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8'),uncertain:!!sig}));timer=setTimeout(()=>stop('timeout'),timeoutMs);signal?.addEventListener('abort',abort,{once:true});});}
export function inspectProbeResult(r){if(r.uncertain)return {status:'INTERRUPTED',reason:r.reason||'process_uncertain',usage:null};const combined=(r.stdout||'')+'\n'+(r.stderr||'');if(/rate.limit|usage limit|quota|insufficient.credits|out of credits|credit balance/i.test(combined))return {status:'BLOCKED',reason:'quota_or_credit_limit',usage:null};if(/approval|ask a human/i.test(r.stderr||'')){let usage=null;try{usage=inspectTrace(r.stdout).usage}catch{}return {status:'BLOCKED',reason:'approval_configuration_warning',usage};}if(r.code!==0)return {status:'FAILED',reason:r.reason||'nonzero_exit',usage:null};try{const x=inspectTrace(r.stdout);if(x.status!=='PASS_TRACE_ONLY')return {status:'FAILED',reason:'trace_not_verified',usage:null};return {status:'PASS',reason:'fixed_response_verified',usage:x.usage};}catch{return {status:'FAILED',reason:'invalid_trace',usage:null}}}
export function createAdapter({enabled=false,env=process.env,spec=windowsSpec,execute=capture}={}){
 async function preflight({signal,cwd}={}){
  if(!checkEnvironment(env))return {status:'BLOCKED',reason:'alternate_credentials_or_endpoint_detected'};
  const work=cwd||fs.mkdtempSync(path.join(os.tmpdir(),'ash-codex-preflight-'));const safeEnv=minimalEnv(env);
  try{
   const call=async mode=>execute({...spec(mode,env),cwd:work,env:safeEnv,timeoutMs:10000,signal});
   const v=preflightSummary(await call('version'),'codex-cli 0.174.0');
   if(!v.exactExpected)return {status:v.uncertain?'INTERRUPTED':'BLOCKED',reason:'cli_version_not_verified',version:v};
   const l=preflightSummary(await call('login'),'Logged in using ChatGPT');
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
   const command=spec(mode,env,ctx);launched=true;const r=await execute({...command,cwd,env:minimalEnv(env),timeoutMs:PRO_MODELS.includes(mode)?180000:60000,signal});if(mode==='probe')return inspectProbeResult(r);if(r.uncertain||r.code!==0||/rate.limit|usage limit|quota|credit|approval|ask a human/i.test(r.stderr||''))return {...inspectProbeResult({...r,stdout:''}),spec:null};if(PRO_MODELS.includes(mode)){try{const x=inspectRoleTrace(r.stdout,mode,ctx);const revise=mode==='pro_review'&&x.spec.verdict==='REVISE';return {status:revise?'FAILED':'PASS',reason:revise?'quality_gate_revise':'role_output_verified',usage:x.usage,spec:x.spec}}catch(e){return {status:'FAILED',reason:'role_output_invalid',usage:e.usage??null,spec:null}}}try{const x=inspectSiteTrace(r.stdout);return {status:'PASS',reason:'site_spec_verified',usage:x.usage,spec:x.spec}}catch(e){return {status:'FAILED',reason:'site_spec_or_trace_invalid',usage:e.usage??null,spec:null}};
  }catch{return {status:launched?'INTERRUPTED':'BLOCKED',reason:'adapter_error',usage:null}} // Keep isolated workspace on uncertain exit.
 }
 return {preflight,probe:({signal}={})=>invoke({signal,mode:'probe'}),site:({signal}={})=>invoke({signal,mode:'site'}),role:(mode,ctx,{signal}={})=>{if(!PRO_MODELS.includes(mode))throw Error('invalid_role');return invoke({signal,mode,ctx})}};
}
