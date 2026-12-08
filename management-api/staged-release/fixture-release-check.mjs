// Fixed no-model smoke test, not a real website delivery.
import {runIntegrated} from './integrated-execution-v2.mjs';
import {design,page,review} from './professional-fixture.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export async function runFixtureCheck(dir){let i=0;const specs=[design,page,review];const result=await runIntegrated({dir,permit:{mode:'synthetic_fixture_only',extraSpendMYR:0,tokenCeiling:1000},fixtureTransport:{async execute(o){if(o.args[0]==='--version')return {code:0,stdout:'codex-cli 0.174.0'};if(o.args[0]==='login')return {code:0,stdout:'Logged in using ChatGPT'};if(i>=3||typeof o.stdin!=='string'||o.args.at(-3)!=='--output-schema'||path.basename(o.args.at(-2))!==['pro_design','pro_develop','pro_review'][i]+'.schema.json')throw Error('fixture_order');const spec=specs[i++];const trace=[{type:'thread.started'},{type:'turn.started'},{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(spec)}},{type:'turn.completed',usage:{input_tokens:100,cached_input_tokens:50,output_tokens:20}}].map(JSON.stringify).join('\n');return {code:0,stdout:trace}}}});return result;}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const result=await runFixtureCheck(path.resolve(process.argv[2]));console.log(JSON.stringify(result));if(result.status!=='PASS')process.exitCode=1}
