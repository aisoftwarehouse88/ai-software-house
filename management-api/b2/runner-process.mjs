// Fixed local health check only; one request via stdin, no shell or real secrets.
import {runOnce} from './runner-client.mjs';
try{let raw='';for await(const c of process.stdin){raw+=c;if(raw.length>1024)throw Error('input_limit')}const x=JSON.parse(raw);if(Object.keys(x).sort().join(',')!=='base,token')throw Error('invalid_input');console.log(JSON.stringify(await runOnce(x)))}catch{console.error('Runner action failed');process.exitCode=1}
