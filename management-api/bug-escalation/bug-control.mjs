// ASH-022 DEC-028: local deterministic bug control. No model or network entrypoint.
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=1000&&!/[\x00-\x1f]/.test(x);
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===ks.slice().sort().join('|');
const assert=(ok,reason)=>{if(!ok)throw Error(reason)};
const usageOK=u=>exact(u,['input','cachedInput','output','total'])&&Object.values(u).every(n=>Number.isSafeInteger(n)&&n>=0)&&u.cachedInput<=u.input&&u.total===u.input+u.output;
const parse=x=>JSON.parse(x);
const N=3;
export function fingerprint(project,def){return digest([project,def.module,def.test,def.expected]);}
// Definitions/check identifiers originate from a frozen test catalogue, not a model response.
function catalogue(project,defs){assert(key(project)&&Array.isArray(defs)&&defs.length>0&&defs.length<=100,'bad_catalogue');const m=new Map();for(const d of defs){assert(exact(d,['module','test','expected','checks','strategies'])&&key(d.module)&&key(d.test)&&key(d.expected)&&Array.isArray(d.checks)&&d.checks.length>0&&d.checks.length<=30&&d.checks.every(key)&&new Set(d.checks).size===d.checks.length&&Array.isArray(d.strategies)&&d.strategies.length>=2&&d.strategies.length<=20&&d.strategies.every(key)&&new Set(d.strategies).size===d.strategies.length,'bad_definition');const id=fingerprint(project,d);assert(!m.has(id),'duplicate_definition');m.set(id,structuredClone(d));}return m;}
export function openBugControl({file,project,definitions,now=Date.now}){
 const defs=catalogue(project,definitions),pin=digest([...defs].sort(([a],[b])=>a.localeCompare(b)));const db=new DatabaseSync(file);
 try{db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS bugs(id TEXT PRIMARY KEY, state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, bug TEXT NOT NULL, kind TEXT NOT NULL, start TEXT NOT NULL, result TEXT); CREATE UNIQUE INDEX IF NOT EXISTS one_active ON attempts((1)) WHERE result IS NULL;`);db.exec('BEGIN IMMEDIATE');const get=db.prepare('SELECT v FROM meta WHERE k=?');const old=get.get('catalogue');if(old)assert(old.v===pin,'catalogue_changed');else{db.prepare('INSERT INTO meta VALUES(?,?)').run('catalogue',pin);db.prepare('INSERT INTO meta VALUES(?,?)').run('frozen','false');}db.exec('COMMIT');}catch(e){try{db.exec('ROLLBACK')}catch{}db.close();throw e;}
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const get=id=>{assert(defs.has(id),'unknown_bug');const r=db.prepare('SELECT state FROM bugs WHERE id=?').get(id);assert(r,'bug_not_observed');return parse(r.state)};
 const save=(id,s)=>db.prepare('INSERT INTO bugs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state').run(id,JSON.stringify(s));
 const active=()=>db.prepare('SELECT * FROM attempts WHERE result IS NULL').get();
 const frozen=()=>db.prepare("SELECT v FROM meta WHERE k='frozen'").get().v==='true';
 const freeze=()=>db.prepare("UPDATE meta SET v='true' WHERE k='frozen'").run();
 const scores=(id,e)=>{const d=defs.get(id);assert(d&&exact(e,['artifactSha256','checks'])&&hex(e.artifactSha256)&&exact(e.checks,d.checks)&&Object.values(e.checks).every(v=>typeof v==='boolean'),'invalid_test_evidence');return Object.values(e.checks).filter(Boolean).length;};
 const checkGate=g=>assert(exact(g,['eligible','extraSpendMYR','quotaVerified','processClear','deadline'])&&g.eligible===true&&g.extraSpendMYR===0&&g.quotaVerified===true&&g.processClear===true&&Number.isSafeInteger(g.deadline)&&now()<g.deadline,'dispatch_ineligible');
 function observe(id,e){return tx(()=>{assert(!frozen()&&!active(),'execution_frozen_or_active');const n=scores(id,e),d=defs.get(id),row=db.prepare('SELECT state FROM bugs WHERE id=?').get(id);let s=row?parse(row.state):{status:'OPEN',failures:0,sinceRca:0,attempts:0,rcaCount:0,highWater:n,approvalHighWater:null,strategy:d.strategies[0],usedStrategies:[d.strategies[0]],history:[],lastEvidence:e};if(row){if(s.status==='PAUSED')return s;if(s.status==='RESOLVED'&&n<d.checks.length){s.regressions=(s.regressions??0)+1;s.sinceRca++;s.status=s.sinceRca>=N?'RCA_REQUIRED':'OPEN';}s.highWater=Math.max(s.highWater,n);s.lastEvidence=e;}if(n===d.checks.length)s.status='RESOLVED';save(id,s);return s;});}
 function reserve(id,kind,gate){return tx(()=>{assert(!frozen()&&!active(),'execution_frozen_or_active');checkGate(gate);const s=get(id);assert(kind==='repair'?s.status==='OPEN':kind==='rca'&&s.status==='RCA_REQUIRED','not_eligible');const r={id:randomUUID(),bug:id,kind,role:kind==='rca'?'AGT-003':'developer',mode:kind==='rca'?'escalation_rca':'repair',strategy:s.strategy,startedAt:now(),deadline:gate.deadline};db.prepare('INSERT INTO attempts VALUES(?,?,?,?,NULL)').run(r.id,id,kind,JSON.stringify(r));return r;});}
 // Completion must be sourced from trusted runner/test harness; model prose cannot directly call this API.
 function finish(id,result){return tx(()=>{const a=db.prepare('SELECT * FROM attempts WHERE id=?').get(id);assert(a,'unknown_attempt');if(a.result){assert(a.result===JSON.stringify(result),'conflicting_receipt');return get(a.bug);}assert(exact(result,['status','usage','evidence','decision'])&&['COMPLETED','UNCERTAIN'].includes(result.status),'bad_receipt');const s=get(a.bug),d=defs.get(a.bug);if(result.status==='UNCERTAIN'||!usageOK(result.usage)){freeze();s.status='PAUSED';s.reason='unknown_usage_or_process';}else if(a.kind==='repair'){
   assert(result.decision===null,'unexpected_decision');const n=scores(a.bug,result.evidence);s.attempts++;s.lastEvidence=result.evidence;s.highWater=Math.max(s.highWater,n);s.history.push({id,kind:'repair',strategy:s.strategy,score:n,artifactSha256:result.evidence.artifactSha256});
   if(n===d.checks.length){s.status='RESOLVED';}else{s.failures++;s.sinceRca++;s.status=s.sinceRca>=N?'RCA_REQUIRED':'OPEN';}
 }else{
   assert(result.evidence===null,'unexpected_evidence');const v=result.decision;assert(exact(v,['mentorSession','ctoSession','verdict','strategy','evidenceAttempt','rationale','testPlan'])&&key(v.mentorSession)&&key(v.ctoSession)&&v.mentorSession!==v.ctoSession&&['CONTINUE','PAUSE'].includes(v.verdict)&&text(v.rationale)&&text(v.testPlan),'invalid_rca');s.rcaCount++;const prior=s.history.filter(x=>x.kind==='repair');const referenced=prior.some(x=>x.id===v.evidenceAttempt);const novel=d.strategies.includes(v.strategy)&&!s.usedStrategies.includes(v.strategy);const progress=s.approvalHighWater===null||s.highWater>s.approvalHighWater;
   // Independent CTO approval and new testable strategy are required. After first escalation,
   // an unchanged best verified test score cannot be overridden by a mentor's optimistic prose.
   if(v.verdict==='CONTINUE'&&referenced&&novel&&progress){s.approvalHighWater=s.highWater;s.strategy=v.strategy;s.usedStrategies.push(v.strategy);s.sinceRca=0;s.status='OPEN';}else{s.status='PAUSED';s.reason=v.verdict==='PAUSE'?'mentor_recommends_pause':!progress?'no_verified_progress':!novel?'strategy_repeated':'rca_evidence_missing';}
   s.history.push({id,kind:'rca',decision:v,score:s.highWater});
 }
 db.prepare('UPDATE attempts SET result=? WHERE id=? AND result IS NULL').run(JSON.stringify(result),id);save(a.bug,s);return s;});}
 function summary(){const rows=db.prepare('SELECT start,result FROM attempts ORDER BY rowid').all();const u={input:0,cachedInput:0,output:0,total:0,unknownReceipts:0};for(const a of rows){const r=a.result?parse(a.result):null;if(usageOK(r?.usage)){for(const k of ['input','cachedInput','output','total'])u[k]+=r.usage[k];}else u.unknownReceipts++;}return {frozen:frozen()||!!active(),active:active()?parse(active().start):null,usage:u,bugs:db.prepare('SELECT id,state FROM bugs ORDER BY id').all().map(x=>({id:x.id,...parse(x.state)}))};}
 return {observe,reserve,finish,summary,get,close:()=>db.close()};
}
