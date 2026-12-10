// Isolated component test harness. Never runs Codex or touches a Founder workspace.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here),temp=fs.mkdtempSync(path.join(os.tmpdir(),'ash-workflow-component-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
try{
 const sources=[['generic-orchestration/project-workflow.mjs','project-workflow.mjs','7a6b7224810fc4f01e50c1ef9935f2a98d90814a6eca94d71f4de73ed96fd11b'],['generic-management/evidence-producer.mjs','evidence-producer.mjs','5ab4dbe6b228896e1710591fc1da92fa1c69ff90d671bffef4b1d58996c3350b'],['generic-project-evidence/project-evidence.mjs','project-evidence.mjs','ed990642abafa9686130cf1ffcd46baec155f1ab1f98fb04efd628e15a2adb90']];
 for(const [source,dest,pin] of sources){const b=fs.readFileSync(path.join(root,source));if(hash(b)!==pin)throw Error('component_source_pin');fs.writeFileSync(path.join(temp,dest),b,{flag:'wx'})}
 for(const name of ['workflow-host.mjs','workflow-service.mjs','management-interface.mjs','workflow-service.test.mjs'])fs.copyFileSync(path.join(here,name),path.join(temp,name),fs.constants.COPYFILE_EXCL);
 for(const name of ['release-controller.mjs','team-release.mjs','unified-remote-bridge.mjs'])fs.copyFileSync(path.join(here,'test-doubles',name),path.join(temp,name),fs.constants.COPYFILE_EXCL);
 const r=spawnSync(process.execPath,['--test',path.join(temp,'workflow-service.test.mjs')],{stdio:'inherit',timeout:30000,env:{PATH:process.env.PATH??''}});if(r.error||r.status!==0)process.exitCode=1;
}finally{fs.rmSync(temp,{recursive:true,force:true})}
