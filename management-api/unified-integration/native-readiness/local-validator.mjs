import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {hash,sha} from './native-roles.mjs';
import {createContainedCapture} from './contained-capture.mjs';
const GATES=['build','security','required-copy','chromium','firefox'];
export function createLocalFixtureValidator(){return Object.freeze({mode:'fixture',async check({candidate,artifact,requiredCopy,signal}){if(signal?.aborted)throw Error('test_cancelled');if(process.platform!=='linux'||sha(candidate)!==artifact)throw Error('fixture_validator_scope');const out=spawnSync('/opt/pyvenv/bin/python',[fileURLToPath(new URL('./website-validator.py',import.meta.url))],{input:JSON.stringify({candidate,artifact,requiredCopy}),encoding:'utf8',timeout:60000,maxBuffer:100000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME??'/tmp',LANG:'C.UTF-8'}});if(out.error||out.status!==0)throw Error('local_validator_inconclusive');const v=JSON.parse(out.stdout);if(!Array.isArray(v)||v.length!==GATES.length||v.some((x,i)=>x.id!==GATES[i]||x.digest!==hash({artifact,id:x.id,status:x.status,detail:x.detail})))throw Error('validator_evidence_binding');return v}})}

// Windows native validator candidate. Not approved for activation in this release. No fallback to a no-sandbox browser.
const nativeValidators=new WeakSet();
export const isNativeValidator=x=>nativeValidators.has(x);
export function createWindowsNativeValidator(config){
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(process.platform!=='win32'||!config||Object.keys(config).sort().join('|')!==['pythonExecutable','pythonSha256','chromiumSha256','firefoxSha256','playwrightVersion','lxmlVersion'].sort().join('|')||!path.isAbsolute(config.pythonExecutable)||!['pythonSha256','chromiumSha256','firefoxSha256'].every(k=>hex(config[k]))||!['playwrightVersion','lxmlVersion'].every(k=>/^\d+\.\d+\.\d+$/.test(config[k])))throw Error('native_validator_config');
 const c=structuredClone(config),exe=c.pythonExecutable;function verify(){const st=fs.lstatSync(exe);if(!st.isFile()||st.isSymbolicLink()||fs.realpathSync(exe)!==exe||sha(fs.readFileSync(exe))!==c.pythonSha256)throw Error('native_validator_executable');}verify();const capture=createContainedCapture(c);
 const instance=Object.freeze({mode:'native',async check({candidate,artifact,requiredCopy,signal}){verify();if(signal?.aborted||sha(candidate)!==artifact)throw Error('native_validator_binding');const env={};for(const k of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)'])if(process.env[k])env[k]=process.env[k];env.PYTHONNOUSERSITE='1';const out=await capture({command:exe,args:['-I',fileURLToPath(new URL('./website-validator.py',import.meta.url))],cwd:path.dirname(exe),stdin:JSON.stringify({candidate,artifact,requiredCopy,native:{chromiumSha256:c.chromiumSha256,firefoxSha256:c.firefoxSha256,playwrightVersion:c.playwrightVersion,lxmlVersion:c.lxmlVersion}}),timeoutMs:60000,maxBytes:100000,env,signal});if(out.uncertain||out.code!==0||signal?.aborted)throw Error('native_validator_inconclusive');const v=JSON.parse(out.stdout);if(!Array.isArray(v)||v.length!==GATES.length||v.some((x,i)=>x.id!==GATES[i]||x.digest!==hash({artifact,id:x.id,status:x.status,detail:x.detail})))throw Error('validator_evidence_binding');return v}});nativeValidators.add(instance);return instance;
}
