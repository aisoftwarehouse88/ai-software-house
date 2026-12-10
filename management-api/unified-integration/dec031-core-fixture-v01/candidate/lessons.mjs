// One narrowly scoped reusable lesson, stored alongside a fresh fixture project's journal.
// Fixture approvals are not live authorization. No cross-project source/code/credential sharing.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {hash} from '../runtime/native-roles.mjs';
const kind='static-service-required-cta-v1';
export function saveFixtureLesson(dbPath,req,status,evidence){
 assert.equal(req.mode,'fixture');assert.equal(status.state,'FIXTURE_VERIFIED');assert.equal(status.artifact,evidence.artifacts.at(-1)?.sha256);assert.equal(status.review,'ACCEPT');
 const r=evidence.receipts.filter(Boolean),review=r.findLast(x=>x.stage==='REVIEW'),qa=r.findLast(x=>x.stage==='QA'),first=evidence.steps.find(x=>x.stage==='CHECK')?.result?.tests,final=evidence.steps.findLast(x=>x.stage==='CHECK')?.result?.tests;
 assert.ok(review&&qa&&review.mode==='fixture'&&qa.mode==='fixture'&&review.session!==qa.session&&review.artifact===status.artifact&&qa.artifact===status.artifact&&review.reply.decision==='ACCEPT'&&qa.reply.decision==='ACCEPT');assert.equal(first.find(x=>x.id==='required-copy').status,'FAIL');assert.ok(final.every(x=>x.status==='PASS'));
 const d={schema:1,kind,mode:'SYNTHETIC_REVIEW_ONLY',sourceProject:req.project,sourceTask:req.task,sourceArtifact:status.artifact,defectFingerprint:hash([req.project,req.task,'required-copy',hash(req.requiredCopy)]),cause:'Required CTA omitted from initial fixture',correction:'Include the current approved CTA as visible body text',regression:'required-copy',reviewReceipt:hash(review),qaReceipt:hash(qa),evidence:hash(final),version:1,applicability:'fictional-static-service-site',approval:'FIXTURE_ONLY'};
 const db=new DatabaseSync(dbPath);try{db.exec('CREATE TABLE IF NOT EXISTS fixture_lessons (kind TEXT PRIMARY KEY, record TEXT NOT NULL, pin TEXT NOT NULL)');db.prepare('INSERT INTO fixture_lessons VALUES(?,?,?)').run(kind,JSON.stringify(d),hash(d));return {record:d,pin:hash(d)}}finally{db.close()}
}
export function getFixtureLesson(dbPath,req){const db=new DatabaseSync(dbPath,{readOnly:true});try{const r=db.prepare('SELECT record,pin FROM fixture_lessons WHERE kind=?').get(kind);if(!r)return null;const d=JSON.parse(r.record);assert.equal(hash(d),r.pin);assert.equal(d.mode,'SYNTHETIC_REVIEW_ONLY');assert.equal(d.approval,'FIXTURE_ONLY');if(req.mode!=='fixture'||req.task!=='landing'||req.project===d.sourceProject||!req.brief.startsWith('Create a fictional home-cleaning service website')||req.requiredCopy.length!==2)return null;return Object.freeze({record:d,pin:r.pin})}finally{db.close()}}
