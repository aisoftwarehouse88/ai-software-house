// Candidate build only. No downloads, automatic activation or changes to the 5.1.0 source.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
export const BASE='34e6384f193876b5c54ec6abc270cce6d51e7656b219204d277903e42249d06b';
export const CANDIDATE='d8f55a562f8c83921201c87985355db3af41ca6f5abfb992c840ea8cc23e6946';
const sha=b=>createHash('sha256').update(b).digest('hex'),check=(x,m)=>{if(!x)throw Error(m)};
const baseFiles=['evidence-producer.mjs','management-interface.mjs','project-evidence.mjs','qa-evidence-manifest.json','qa-evidence.mjs','release-controller.mjs','team-dispatch.mjs','team-release.mjs','unified-remote-bridge.mjs','unified-service.mjs'];
export const WORKFLOW_FILES=[...baseFiles,'project-workflow.mjs','workflow-host.mjs'].sort();
const read=p=>{const s=fs.lstatSync(p);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=2000000&&fs.realpathSync(p)===p,'unsafe_source');return fs.readFileSync(p)};
export function buildWorkflowRuntime(base,source,dest){
 check([base,source,dest].every(p=>path.isAbsolute(p)&&path.resolve(p)===p)&&!fs.existsSync(dest),'invalid_build');
 const raw=read(path.join(base,'launcher-manifest.json'));check(sha(raw)===BASE,'base_manifest_pin');const m=JSON.parse(raw);
 check(JSON.stringify(m.files.map(f=>f.name))===JSON.stringify(baseFiles)&&JSON.stringify(fs.readdirSync(base).sort())===JSON.stringify([...baseFiles,'launcher-manifest.json'].sort()),'base_inventory');
 const contents=new Map();for(const f of m.files){const b=read(path.join(base,f.name));check(sha(b)===f.sha256,'base_payload');contents.set(f.name,b)}
 for(const [name,src] of [['management-interface.mjs','workflow-integration/management-interface.mjs'],['unified-service.mjs','workflow-integration/workflow-service.mjs'],['workflow-host.mjs','workflow-integration/workflow-host.mjs'],['project-workflow.mjs','generic-orchestration/project-workflow.mjs']])contents.set(name,read(path.join(source,src)));
 const manifest=Buffer.from(JSON.stringify({schema:1,version:'5.2.0',mode:'deterministic_only',files:WORKFLOW_FILES.map(name=>({name,sha256:sha(contents.get(name))}))}));
 check(sha(manifest)===CANDIDATE&&manifest.equals(read(path.join(source,'workflow-integration/runtime-5.2.0-candidate-manifest.json'))),'candidate_pin');
 fs.mkdirSync(dest,{mode:0o700});try{for(const name of WORKFLOW_FILES)fs.writeFileSync(path.join(dest,name),contents.get(name),{flag:'wx',mode:0o600});fs.writeFileSync(path.join(dest,'launcher-manifest.json'),manifest,{flag:'wx',mode:0o600})}catch(e){throw Error('build_incomplete_preserve_destination',{cause:e})}return CANDIDATE;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(buildWorkflowRuntime(...process.argv.slice(2).map(p=>path.resolve(p))));
