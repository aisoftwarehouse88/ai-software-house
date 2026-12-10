// Derive the bridge isolation candidate from exact 5.2.0; no activation or downloads.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {CANDIDATE as BASE,WORKFLOW_FILES} from './build-workflow-runtime.mjs';
export const BRIDGE_RELEASE='a714c0565d2f6ac5e9d9b0999c775d9116e61eb0b08047eec1a0093d791a806c';
const sha=b=>createHash('sha256').update(b).digest('hex'),check=(x,m)=>{if(!x)throw Error(m)};
const read=p=>{const s=fs.lstatSync(p);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=2000000&&fs.realpathSync(p)===p,'unsafe_source');return fs.readFileSync(p)};
export function buildBridgeRuntime(base,source,dest){
 check([base,source,dest].every(p=>path.isAbsolute(p)&&path.resolve(p)===p)&&!fs.existsSync(dest),'invalid_build');
 const raw=read(path.join(base,'launcher-manifest.json'));check(sha(raw)===BASE,'base_manifest_pin');const m=JSON.parse(raw);
 check(JSON.stringify(m.files.map(f=>f.name))===JSON.stringify(WORKFLOW_FILES)&&JSON.stringify(fs.readdirSync(base).sort())===JSON.stringify([...WORKFLOW_FILES,'launcher-manifest.json'].sort()),'base_inventory');
 const contents=new Map();for(const f of m.files){const b=read(path.join(base,f.name));check(sha(b)===f.sha256,'base_payload');contents.set(f.name,b)}
 for(const name of ['management-interface.mjs','workflow-host.mjs','unified-service.mjs'])contents.set(name,read(path.join(source,'bridge-isolation',name)));
 const manifest=Buffer.from(JSON.stringify({schema:1,version:'5.2.1',mode:'deterministic_only',files:WORKFLOW_FILES.map(name=>({name,sha256:sha(contents.get(name))}))}));
 check(sha(manifest)===BRIDGE_RELEASE&&manifest.equals(read(path.join(source,'bridge-isolation/runtime-5.2.1-candidate-manifest.json'))),'bridge_candidate_pin');
 fs.mkdirSync(dest,{mode:0o700});for(const name of WORKFLOW_FILES)fs.writeFileSync(path.join(dest,name),contents.get(name),{flag:'wx',mode:0o600});fs.writeFileSync(path.join(dest,'launcher-manifest.json'),manifest,{flag:'wx',mode:0o600});return BRIDGE_RELEASE;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(buildBridgeRuntime(...process.argv.slice(2).map(p=>path.resolve(p))));
