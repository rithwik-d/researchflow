import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, departments, stages } from './store.js';
import { server } from './server.js';
let db;
const draft = {
  title: 'Wetland field survey',
  department: 'Biology',
  due: '2025-12-10',
  actor: 'Reviewer A',
};
const action = {
  stage: 'Submitted',
  actor: 'Reviewer B',
  version: 1,
  note: 'Ready for review',
  due: '2026-01-10',
};
beforeEach(() => {
  db = openStore();
});
afterEach(() => db.close());

test('seed has 2400 proposals across eight departments', () => {
  assert.equal(db.report().total, 2400);
  assert.equal(departments.length, 8);
  for (const department of departments) assert.equal(db.report({ department }).total, 300);
});
test('seven stage groups reconcile to the register', () => {
  const report = db.report();
  assert.equal(stages.length, 7);
  for (const group of report.byStage) {
    assert(group.n > 0);
    assert.equal(db.report({ stage: group.stage }).total, group.n);
  }
});
test('baseline queue is scoped to overdue active records', () => {
  const pending = db.report({ follow: '1' });
  assert.equal(pending.total, 171);
  assert.equal(db.report().followUp, 171);
  assert(pending.rows.every((r) => r.active && r.due < '2025-12-31'));
});
test('cutoff is exclusive and recomputed', () => {
  assert.equal(db.report({ asOf: '2025-12-01' }).followUp, 0);
  assert(db.report({ asOf: '2026-02-01' }).followUp > 171);
  const p = db.create(draft);
  assert.equal(db.report({ asOf: p.due, q: String(p.id) }).followUp, 0);
});
test('closed and declined records never require follow-up', () => {
  for (const stage of ['Closed', 'Declined'])
    assert.equal(db.report({ stage, asOf: '2030-01-01' }).followUp, 0);
});
test('paging is deterministic and non-overlapping', () => {
  const rows = [...db.report().rows, ...db.report({ page: '2' }).rows];
  assert.equal(new Set(rows.map((p) => p.id)).size, 40);
  assert.deepEqual(db.report({ page: '121' }).rows, []);
});
test('title search is case insensitive and parameters are literal', () => {
  assert(db.report({ q: 'POLLINATOR' }).total > 0);
  assert.equal(db.report({ q: "' OR 1=1 --" }).total, 0);
});
test('creating a draft records the reviewer and adds to the queue', () => {
  const p = db.create(draft);
  assert.equal(p.stage, 'Draft');
  assert.equal(p.history[0].actor, draft.actor);
  assert.equal(db.report().followUp, 172);
});
test('invalid dates, departments and empty titles cannot be stored', () => {
  for (const change of [{ title: ' ' }, { department: 'Unknown' }, { due: '2025-02-29' }])
    assert.throws(() => db.create({ ...draft, ...change }));
  assert.equal(db.report().total, 2400);
});
test('legal transitions append history and recalculate follow-up', () => {
  const { id } = db.create(draft);
  const p = db.update(id, action);
  assert.equal(p.version, 2);
  assert.deepEqual(
    p.history.map((e) => e.stage),
    ['Submitted', 'Draft'],
  );
  assert.equal(p.history[0].note, action.note);
  assert.equal(db.report().followUp, 171);
});
test('revision loop, approval and closure are enforced', () => {
  let p = db.create(draft);
  for (const stage of [
    'Submitted',
    'Revision requested',
    'Submitted',
    'In review',
    'Approved',
    'Closed',
  ])
    p = db.update(p.id, { ...action, stage, version: p.version, due: draft.due });
  assert.equal(p.next.length, 0);
  assert.equal(db.report().followUp, 171);
  assert.throws(() => db.update(p.id, { ...action, version: p.version }), /transition/);
});
test('skipping review is rejected without changing the draft', () => {
  const p = db.create(draft);
  assert.throws(() => db.update(p.id, { ...action, stage: 'Approved' }), /transition/);
  assert.deepEqual(db.detail(p.id), p);
});
test('stale writers cannot overwrite a newer decision', () => {
  const { id } = db.create(draft);
  db.update(id, action);
  assert.throws(() => db.update(id, action), { status: 409 });
  assert.equal(db.detail(id).history.length, 2);
});
test('failed audit insert rolls back the status change', () => {
  const p = db.create(draft);
  assert.throws(() => db.update(p.id, { ...action, note: '  ' }), /Note/);
  assert.deepEqual(db.detail(p.id), p);
});
test('invalid filters and absent IDs return explicit errors', () => {
  for (const params of [{ page: '-1' }, { stage: 'Bad' }, { department: 'Other' }, { asOf: 'bad' }])
    assert.throws(() => db.report(params), { status: 400 });
  assert.throws(() => db.detail(9000), { status: 404 });
});
test('a restart preserves edits and never reseeds an existing register', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rf-'));
  const path = join(dir, 'test.sqlite');
  const a = openStore(path),
    p = a.create(draft);
  a.close();
  const b = openStore(path);
  try {
    assert.equal(b.report().total, 2401);
    assert.deepEqual(b.detail(p.id), p);
  } finally {
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('HTTP create, change, lookup and error responses', async () => {
  const app = server(db);
  await new Promise((resolve, reject) => app.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const url = 'http://127.0.0.1:' + app.address().port + '/api/proposals';
    const headers = { 'Content-Type': 'application/json' };
    const post = await fetch(url, { method: 'POST', headers, body: JSON.stringify(draft) });
    assert.equal(post.status, 201);
    const resource = url + '/' + (await post.json()).id;
    const patch = await fetch(resource, { method: 'PATCH', headers, body: JSON.stringify(action) });
    assert.equal(patch.status, 200);
    assert.equal((await (await fetch(resource)).json()).stage, 'Submitted');
    assert.equal((await fetch(url, { method: 'POST', headers, body: '{' })).status, 400);
    assert.equal((await fetch(url, { headers: { Origin: 'https://example.org' } })).status, 403);
    assert.equal((await fetch(url + '/9999')).status, 404);
  } finally {
    app.close();
  }
});
