import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const registry = JSON.parse(read('config/agent-registry.json'));
assert.equal(registry.roles.length,16);
assert.equal(new Set(registry.roles.map(r=>r.id)).size,16);
const configured = registry.roles.filter(r=>r.status==='configured_pending_runtime_test');
assert.equal(configured.length,7);
const files = fs.readdirSync(path.join(root,'.codex/agents')).filter(n=>n.endsWith('.toml')).sort();
assert.deepEqual(files,configured.filter(r=>r.id!=='AGT-001').map(r=>r.name+'.toml').sort());
// All generated custom agent values use one-line TOML basic strings; JSON.parse validates this restricted format.
for (const r of configured.filter(r=>r.id!=='AGT-001')) {
 const entries = new Map();
 for (const line of read(r.entry).split(/\r?\n/)) {
  if (!line.trim() || line.trimStart().startsWith('#')) continue;
  const m = /^([a-z_]+) = (.+)$/.exec(line);
  assert.ok(m, 'Invalid field: '+r.entry);
  assert.ok(!entries.has(m[1]), 'Duplicate field: '+m[1]);
  entries.set(m[1],JSON.parse(m[2]));
 }
 assert.deepEqual([...entries.keys()].sort(),['name','description','developer_instructions','model','model_reasoning_effort'].sort());
 assert.equal(entries.get('name'),r.name);
 assert.equal(entries.get('model'),r.initialModel);
 assert.equal(entries.get('model_reasoning_effort'),r.initialEffort);
 assert.ok(entries.get('description').length>0 && entries.get('developer_instructions').length>0);
 console.log('PASS '+r.id+' '+r.name);
}
const parent=read('.codex/config.toml');
assert.match(parent,/^model = "gpt-6\.2-sol"$/m);
assert.match(parent,/^model_reasoning_effort = "medium"$/m);
assert.match(parent,/^max_concurrent_threads_per_session = 1$/m);
assert.ok(read('AGENTS.md').includes('AGT-001'));
assert.equal(registry.policy.additionalSpendMYR,0);
console.log('ASH-013 STATIC CHECK PASS — 7 configured, 9 deferred; native runtime not tested by this script.');
