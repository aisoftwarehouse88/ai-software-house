// Fixed Codex invocation transport. Only command discovery uses PowerShell;
// model arguments use Node's direct child process argv, and prompt is stdin.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {SITE_PROMPT} from './site-spec.mjs';
import {PRO_MODELS,rolePrompt} from './professional-validation-v2.mjs';
export const PINNED_VERSION='0.174.0';
export const MODEL='gpt-6.2-sol';
const FLAGS=['-a','never','-c','approval_policy="never"','exec','--json','--sandbox','read-only','--ignore-user-config','--skip-git-repo-check','--ephemeral','-c','forced_login_method="chatgpt"','-c','model_provider="openai"','-m',MODEL];
export function nativeArgs(mode,ctx={}){
 if(mode==='version')return {args:['--version']};
 if(mode==='login')return {args:['login','status']};
 const stdin=mode==='probe'?'Do not read files, use tools or modify anything. Reply only ASH_CODEX_OK.':mode==='site'?SITE_PROMPT:PRO_MODELS.includes(mode)?rolePrompt(mode,ctx):null;
 if(typeof stdin!=='string'||!stdin.length||Buffer.byteLength(stdin,'utf8')>65536||stdin.includes('\0'))throw Error('invalid_prompt_or_mode');
 return {args:[...FLAGS,'-'],stdin};
}
export function installedTarget(source,{node=process.execPath}={}){
 if(typeof source!=='string'||!path.isAbsolute(source)||!path.isAbsolute(node))throw Error('unsupported_cli_install');
 const name=path.basename(source).toLowerCase();
 const st=fs.lstatSync(source);if(!st.isFile()||st.isSymbolicLink())throw Error('unsafe_cli_install');
 if(name==='codex.exe')return {command:source,prefix:[],kind:'native_exe'};
 if(name!=='codex.ps1'&&name!=='codex.cmd')throw Error('unsupported_cli_install');
 const root=path.join(path.dirname(source),'node_modules','@openai','codex');
 const pkgPath=path.join(root,'package.json');const p=fs.lstatSync(pkgPath);if(!p.isFile()||p.isSymbolicLink()||p.size>100000)throw Error('unsafe_cli_install');
 const pkg=JSON.parse(fs.readFileSync(pkgPath,'utf8'));
 if(pkg.name!=='@openai/codex'||pkg.version!==PINNED_VERSION||pkg.bin?.codex!=='bin/codex.js')throw Error('cli_package_not_verified');
 const entry=path.join(root,'bin','codex.js');const e=fs.lstatSync(entry);if(!e.isFile()||e.isSymbolicLink()||e.size>2000000||path.relative(fs.realpathSync(root),fs.realpathSync(entry))!==path.join('bin','codex.js'))throw Error('unsafe_cli_install');
 return {command:node,prefix:[entry],kind:'npm_node_entry'};
}
export function resolveWindowsTarget(env,{discover=spawnSync,platform=process.platform,cwd}={}){
 if(platform!=='win32')throw Error('windows_only');
 const sr=Object.entries(env).find(([k])=>k.toLowerCase()==='systemroot')?.[1];if(!sr||!path.isAbsolute(sr))throw Error('windows_root_missing');
 const script="$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $c=Get-Command codex -ErrorAction Stop | Select-Object -First 1; if($c.CommandType -notin @('Application','ExternalScript') -or -not $c.Source) { exit 42 }; [Console]::WriteLine([string]$c.Source)";
 const r=discover(path.join(sr,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{env,cwd,encoding:'utf8',timeout:10000,maxBuffer:10000,windowsHide:true,shell:false});
 if(r.error||r.status!==0||typeof r.stdout!=='string'||/[\r\n]/.test(r.stdout.trim()))throw Error('cli_discovery_failed');
 return installedTarget(r.stdout.trim());
}
export function nativeSpec(target,mode,ctx={}){const x=nativeArgs(mode,ctx);return {command:target.command,args:[...target.prefix,...x.args],...(x.stdin===undefined?{}:{stdin:x.stdin})};}
