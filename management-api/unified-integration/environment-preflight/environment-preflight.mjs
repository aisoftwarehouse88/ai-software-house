// RC4 environment safety gate with fixed, redacted classifications. No variable values or unknown names leave this function.
// Retains the exact previous nonempty-prefix deny rule; no context marker is silently stripped or exempted.
const denied=/^(OPENAI_|CODEX_|AZURE_OPENAI_|ANTHROPIC_API_KEY)/i;
const groups=Object.freeze({
 credentials:['OPENAI_API_KEY','OPENAI_ACCESS_TOKEN','OPENAI_AUTH_TOKEN','CODEX_API_KEY','CODEX_ACCESS_TOKEN','CODEX_AUTH_TOKEN','CODEX_REFRESH_TOKEN','AZURE_OPENAI_API_KEY','ANTHROPIC_API_KEY'],
 configuration:['CODEX_HOME','CODEX_CONFIG','CODEX_CONFIG_PATH','OPENAI_BASE_URL','OPENAI_API_BASE','OPENAI_ORG_ID','OPENAI_ORGANIZATION','OPENAI_PROJECT_ID','AZURE_OPENAI_ENDPOINT','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_MODEL_PROVIDER','CODEX_API_BASE_URL'],
 session:['CODEX_THREAD_ID','CODEX_SESSION_ID','CODEX_TOOL_CALL_ID','CODEX_VERSION','CODEX_CI','CODEX_MANAGED_BY_NPM','CODEX_MANAGED_BY_BUN'],
 restrictedContext:['CODEX_SANDBOX','CODEX_SANDBOX_NETWORK_DISABLED','CODEX_PERMISSION_PROFILE','CODEX_NETWORK_PROXY_ACTIVE','CODEX_CREDENTIAL_BROKER_ACTIVE']
});
const map=new Map(Object.entries(groups).flatMap(([group,names])=>names.map(name=>[name,group])));
export function inspectAlternateEnvironment(env=process.env){
 const observed=Object.fromEntries(Object.keys(groups).map(g=>[g,new Set()]));let unknownCount=0,matchedCount=0;
 for(const [key,value] of Object.entries(env)){
  if(!value||!denied.test(key))continue;
  matchedCount++;const name=key.toUpperCase(),group=map.get(name);
  if(group)observed[group].add(name);else unknownCount++;
 }
 const categories=Object.fromEntries(Object.entries(observed).map(([g,names])=>[g,[...names].sort()]));
 // Session/installation markers are only diagnostic evidence, not proof of a safe or inactive parent.
 // Never permit a blocked context, remove env variables, or inherit an alternate profile/endpoint.
 const blocked=matchedCount>0;
 const guidance=!blocked?'continue_normal_preflight':categories.credentials.length||categories.configuration.length||categories.restrictedContext.length||unknownCount?'review_environment_without_values':'use_independent_windows_session';
 return {schema:1,stage:'environment_preflight',status:blocked?'BLOCKED':'CLEAR',matchedCount,categories,unknownCount,guidance};
}
