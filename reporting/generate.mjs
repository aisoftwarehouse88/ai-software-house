import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {buildReport,markdown,selfTest} from "./core.mjs";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const paths={
  "local": "qa/evidence/stillform-http.json",
  "online": "deployment/evidence/online-browser-qa.json",
  "smoke": "deployment/evidence/online-smoke.json",
  "loop": "bugfix/evidence/loop-report.json",
  "retest": "bugfix/evidence/qa-1/qa-report.json",
  "failed": "bugfix/evidence/qa-0/qa-report.json",
  "manifest": "deployment/manifest.json",
  "repair": "bugfix/evidence/repair-1/codex.jsonl",
  "repairUsage": "bugfix/evidence/repair-1/usage.json"
};
const c=JSON.parse(readFileSync(resolve(root,"reporting/input.json"),"utf8"));
const e=Object.fromEntries(Object.entries(paths).map(([k,p])=>{const raw=readFileSync(resolve(root,p),"utf8");return [k,k==="repair"?raw:JSON.parse(raw)];}));
const tests=selfTest(c,e);if(tests.some(x=>x.status!=="PASS")){console.error(JSON.stringify(tests,null,2));process.exit(1);}
const r=buildReport(c,e);
const out=resolve(root,"reporting/generated");mkdirSync(out,{recursive:true});
for(const [name,content] of [["report.json",JSON.stringify(r,null,2)+"\n"],["report.md",markdown(r)],["tests.json",JSON.stringify(tests,null,2)+"\n"]])writeFileSync(resolve(out,name),content);
console.log(tests.length+" tests PASS; generated reports in reporting/generated");
