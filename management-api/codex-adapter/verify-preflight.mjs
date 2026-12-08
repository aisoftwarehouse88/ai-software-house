import {createAdapter} from './codex-adapter.mjs';
// This script only invokes version and login status. It cannot call probe/exec.
const report=await createAdapter().preflight();
console.log(JSON.stringify({...report,modelCalls:0},null,2));
if(report.status!=='PASS')process.exitCode=1;
