import {runTeamAction} from './team-release.mjs';
const [root,work,action,rendererRoot]=process.argv.slice(2);
try {await runTeamAction(root,work,action,rendererRoot)}catch(e){console.error('TEAM STOP: '+(/^[a-z0-9_]{1,100}$/.test(e?.message??'')?e.message:'team_integration_error'));process.exitCode=1}
