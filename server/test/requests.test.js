const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { api, pool, reset, tokens, newRequest, NOW, setNow } = require('./helpers');
const { HOUR } = require('../src/rules');

// seed rows at NOW: 1 New urgent (due in 1 h), 2 Triaged (due exactly now),
// 3 Assigned to Kamal (2 h late), 4 Closed (due 10 h ago)
let t;
before(async () => { t = await tokens(); });
beforeEach(reset);
after(() => pool.end());

const historyCount = async (id) =>
  (await pool.query('SELECT count(*)::int AS n FROM request_events WHERE request_id = $1', [id])).rows[0].n;

// every request row and history row, to show a refused call changed nothing
const snapshot = async () => ({
  requests: (await pool.query('SELECT * FROM requests ORDER BY id')).rows,
  events: (await pool.query('SELECT * FROM request_events ORDER BY id')).rows,
});

// ---------- create ----------

test('T19 create: 201 with reference, New status, due time from priority', async () => {
  const res = await api.post('/requests').set('Authorization', t.intake).send(newRequest({ priority: 'urgent' }));
  assert.equal(res.status, 201);
  assert.match(res.body.reference, /^SR-2026-\d{6}$/);
  assert.equal(res.body.status, 'New');
  assert.equal(res.body.version, 1);
  assert.equal(new Date(res.body.due_at).getTime(), NOW.getTime() + 4 * HOUR);
  assert.equal(res.body.payload_hash, undefined);
  assert.equal(await historyCount(res.body.id), 1);
});

test('T20 create: same clientRequestId and same details returns the same request (200)', async () => {
  const body = newRequest();
  const first = await api.post('/requests').set('Authorization', t.intake).send(body);
  const again = await api.post('/requests').set('Authorization', t.intake).send(body);
  assert.equal(first.status, 201);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, first.body.id);
  const n = await pool.query('SELECT count(*)::int AS n FROM requests WHERE client_request_id = $1', [body.clientRequestId]);
  assert.equal(n.rows[0].n, 1);
});

test('T21 create: same clientRequestId with different details is 409', async () => {
  const body = newRequest();
  await api.post('/requests').set('Authorization', t.intake).send(body);
  const res = await api.post('/requests').set('Authorization', t.intake).send({ ...body, priority: 'low' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'IDEMPOTENCY_CONFLICT');
});

test('T22 create: two identical sends at the same time make one request', async () => {
  const body = newRequest();
  const [a, b] = await Promise.all([
    api.post('/requests').set('Authorization', t.intake).send(body),
    api.post('/requests').set('Authorization', t.intake).send(body),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(a.body.id, b.body.id);
});

test('T23 create: missing or invalid fields are 400', async () => {
  const res = await api.post('/requests').set('Authorization', t.intake)
    .send(newRequest({ category: 'gardening', title: '' }));
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.error.details.map((d) => d.field).sort(), ['category', 'title']);
});

test('T24 create: location of another customer is 422', async () => {
  const before = await snapshot();
  const res = await api.post('/requests').set('Authorization', t.intake).send(newRequest({ locationId: 3 }));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, 'INVALID_LOCATION');
  assert.deepEqual(await snapshot(), before);
});

test('T25 create: only intake may create (403)', async () => {
  const before = await snapshot();
  const res = await api.post('/requests').set('Authorization', t.coord).send(newRequest());
  assert.equal(res.status, 403);
  assert.deepEqual(await snapshot(), before);
});

// ---------- queue ----------

test('T26 queue: overdue flag uses the strict rule (exactly due is not overdue)', async () => {
  const res = await api.get('/requests?pageSize=50').set('Authorization', t.coord);
  assert.equal(res.status, 200);
  const flags = Object.fromEntries(res.body.items.map((r) => [r.client_request_id, r.is_overdue]));
  assert.deepEqual(flags, {
    'seed-before-due': false, 'seed-exactly-due': false, 'seed-after-due': true, 'seed-closed': false,
  });
});

test('T27 queue: overdue filter matches the flag, and changes as time passes', async () => {
  let res = await api.get('/requests?overdue=true').set('Authorization', t.coord);
  assert.deepEqual(res.body.items.map((r) => r.client_request_id), ['seed-after-due']);

  setNow(new Date(NOW.getTime() + 1)); // one millisecond later
  res = await api.get('/requests?overdue=true').set('Authorization', t.coord);
  assert.deepEqual(res.body.items.map((r) => r.client_request_id).sort(), ['seed-after-due', 'seed-exactly-due']);

  res = await api.get('/requests?overdue=false').set('Authorization', t.coord);
  assert.deepEqual(res.body.items.map((r) => r.client_request_id).sort(), ['seed-before-due', 'seed-closed']);
});

test('T28 queue: filters by status, priority and search', async () => {
  let res = await api.get('/requests?status=Triaged').set('Authorization', t.coord);
  assert.deepEqual(res.body.items.map((r) => r.title), ['Water leak']);
  res = await api.get('/requests?priority=urgent').set('Authorization', t.coord);
  assert.deepEqual(res.body.items.map((r) => r.title), ['No power']);
  res = await api.get('/requests?search=kandy').set('Authorization', t.coord); // customer name
  assert.deepEqual(res.body.items.map((r) => r.title), ['Network down']);
  assert.equal(res.body.items[0].location_label, 'Main store'); // location shown in the queue
  assert.ok(res.body.items[0].location_address);
  res = await api.get('/requests?search=SR-2026-000004').set('Authorization', t.coord);
  assert.equal(res.body.total, 1);
});

test('T29 queue: paging with total; earliest deadline first, finished last', async () => {
  const first = await api.get('/requests?page=1&pageSize=3').set('Authorization', t.coord);
  assert.equal(first.body.total, 4);
  assert.deepEqual(first.body.items.map((r) => r.title), ['Network down', 'Water leak', 'No power']);
  const second = await api.get('/requests?page=2&pageSize=3').set('Authorization', t.coord);
  assert.deepEqual(second.body.items.map((r) => r.title), ['AC not cooling']);
  const bad = await api.get('/requests?pageSize=1000').set('Authorization', t.coord);
  assert.equal(bad.status, 400);
});

test('T30 queue: status counts match the current filters', async () => {
  const counts = async (url, who = t.coord) => {
    const res = await api.get(url).set('Authorization', who);
    const sum = Object.values(res.body.statusCounts).reduce((a, b) => a + b, 0);
    assert.equal(sum, res.body.total, `counts add up to total for ${url}`);
    return res.body.statusCounts;
  };
  assert.deepEqual(await counts('/requests?pageSize=1'),
    { New: 1, Triaged: 1, Assigned: 1, Resolved: 0, Closed: 1 });
  assert.deepEqual(await counts('/requests?overdue=true'),
    { New: 0, Triaged: 0, Assigned: 1, Resolved: 0, Closed: 0 });
  assert.deepEqual(await counts('/requests?search=lotus'),
    { New: 1, Triaged: 1, Assigned: 0, Resolved: 0, Closed: 0 });
  assert.deepEqual(await counts('/requests?priority=normal'),
    { New: 0, Triaged: 1, Assigned: 0, Resolved: 0, Closed: 1 });
  assert.deepEqual(await counts('/requests?status=Closed'),
    { New: 0, Triaged: 0, Assigned: 0, Resolved: 0, Closed: 1 });
  assert.deepEqual(await counts('/requests', t.tech1),
    { New: 0, Triaged: 0, Assigned: 1, Resolved: 0, Closed: 0 });
});

test('T31 queue: a technician sees only their own requests', async () => {
  const kamal = await api.get('/requests').set('Authorization', t.tech1);
  assert.deepEqual(kamal.body.items.map((r) => r.title), ['Network down']);
  const nimal = await api.get('/requests').set('Authorization', t.tech2);
  assert.deepEqual(nimal.body.items.map((r) => r.title), ['AC not cooling']);
});

// ---------- view ----------

test('T32 view: detail has customer, location and history in order', async () => {
  const res = await api.get('/requests/4').set('Authorization', t.coord);
  assert.equal(res.status, 200);
  assert.equal(res.body.customer_name, 'Galle Bay Hotel');
  assert.ok(res.body.location_address);
  assert.deepEqual(res.body.history.map((h) => h.to_status), ['New', 'Triaged', 'Assigned', 'Resolved', 'Closed']);
});

test("T33 view: a technician gets 404 for someone else's request", async () => {
  assert.equal((await api.get('/requests/3').set('Authorization', t.tech1)).status, 200);
  assert.equal((await api.get('/requests/4').set('Authorization', t.tech1)).status, 404);
  assert.equal((await api.get('/requests/999').set('Authorization', t.coord)).status, 404);
});

// ---------- correct ----------

test('T34 correct: intake fixes a New request; new priority moves the due time', async () => {
  const res = await api.patch('/requests/1').set('Authorization', t.intake)
    .send({ version: 1, title: 'No power in kitchen', priority: 'low' });
  assert.equal(res.status, 200);
  assert.equal(res.body.version, 2);
  assert.equal(res.body.title, 'No power in kitchen');
  const created = (await pool.query('SELECT created_at FROM requests WHERE id = 1')).rows[0].created_at;
  assert.equal(new Date(res.body.due_at).getTime(), created.getTime() + 72 * HOUR);

  const detail = await api.get('/requests/1').set('Authorization', t.intake);
  const last = detail.body.history.at(-1);
  assert.equal(last.type, 'updated');
  assert.deepEqual(last.details.title, { from: 'No power', to: 'No power in kitchen' });
});

test('T53 correct: a new location shows location names in the history', async () => {
  const res = await api.patch('/requests/1').set('Authorization', t.intake)
    .send({ version: 1, locationId: 2 });
  assert.equal(res.status, 200);
  assert.equal(res.body.location_id, 2);
  const detail = await api.get('/requests/1').set('Authorization', t.intake);
  const last = detail.body.history.at(-1);
  assert.deepEqual(last.details.locationId, { from: 1, to: 2 });
  assert.equal(last.from_location_label, 'Head office');
  assert.equal(last.to_location_label, 'Warehouse');
  assert.equal(detail.body.location_label, 'Warehouse');
});

test('T35 correct: old version is 409 and changes nothing', async () => {
  const res = await api.patch('/requests/2').set('Authorization', t.intake).send({ version: 7, title: 'x' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'VERSION_CONFLICT');
  assert.equal(res.body.error.details.currentVersion, 1);
  assert.equal(await historyCount(2), 2);
});

test('T36 correct: only New or Triaged (422), only intake (403)', async () => {
  const late = await api.patch('/requests/3').set('Authorization', t.intake).send({ version: 1, title: 'x' });
  assert.equal(late.status, 422);
  assert.equal(late.body.error.code, 'INVALID_STATE');
  const coord = await api.patch('/requests/1').set('Authorization', t.coord).send({ version: 1, title: 'x' });
  assert.equal(coord.status, 403);
});

// ---------- lifecycle ----------

test('T37 lifecycle: full path with the right role at each step', async () => {
  const created = await api.post('/requests').set('Authorization', t.intake).send(newRequest());
  const id = created.body.id;
  const move = (who, body) => api.patch(`/requests/${id}/status`).set('Authorization', t[who]).send(body);

  assert.equal((await move('intake', { version: 1, status: 'Triaged' })).status, 200);
  const assigned = await move('coord', { version: 2, status: 'Assigned', assigneeId: 3 });
  assert.equal(assigned.status, 200);
  assert.equal(assigned.body.assignee_id, 3);
  const resolved = await move('tech1', { version: 3, status: 'Resolved', notes: 'Replaced socket' });
  assert.equal(resolved.status, 200);
  assert.ok(resolved.body.resolved_at);
  const closed = await move('coord', { version: 4, status: 'Closed' });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.version, 5);
  assert.ok(closed.body.closed_at);
  assert.equal(await historyCount(id), 5);
});

test('T38 lifecycle: wrong role for a step is 403', async () => {
  const cases = [
    ['coord', 1, { version: 1, status: 'Triaged' }],
    ['intake', 2, { version: 1, status: 'Assigned', assigneeId: 4 }],
    ['coord', 3, { version: 1, status: 'Resolved', notes: 'x' }],
    ['tech1', 3, { version: 1, status: 'Closed' }],
  ];
  const before = await snapshot();
  for (const [who, id, body] of cases) {
    const res = await api.patch(`/requests/${id}/status`).set('Authorization', t[who]).send(body);
    assert.equal(res.status, 403, `${who} -> ${body.status}`);
  }
  assert.deepEqual(await snapshot(), before);
});

test('T39 lifecycle: only the assigned technician can resolve', async () => {
  const before = await snapshot();
  const res = await api.patch('/requests/3/status').set('Authorization', t.tech2)
    .send({ version: 1, status: 'Resolved', notes: 'done' });
  assert.equal(res.status, 404);
  assert.deepEqual(await snapshot(), before);
});

test('T40 lifecycle: skipping a step or reopening is 422', async () => {
  const before = await snapshot();
  const skip = await api.patch('/requests/1/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 3 });
  assert.equal(skip.status, 422);
  assert.equal(skip.body.error.code, 'INVALID_TRANSITION');
  const reopen = await api.patch('/requests/4/status').set('Authorization', t.intake)
    .send({ version: 1, status: 'Triaged' });
  assert.equal(reopen.status, 422);
  const bad = await api.patch('/requests/1/status').set('Authorization', t.intake)
    .send({ version: 1, status: 'New' });
  assert.equal(bad.status, 400);
  assert.deepEqual(await snapshot(), before);
});

test('T41 lifecycle: technician must be active and have the category skill', async () => {
  // request 2 is plumbing: Kamal (electrical, network) is not eligible
  const wrongSkill = await api.patch('/requests/2/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 3 });
  assert.equal(wrongSkill.status, 422);
  assert.equal(wrongSkill.body.error.code, 'TECHNICIAN_NOT_ELIGIBLE');

  await pool.query('UPDATE users SET active = false WHERE id = 4');
  const inactive = await api.patch('/requests/2/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 4 });
  assert.equal(inactive.status, 422);

  const notTech = await api.patch('/requests/2/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 2 });
  assert.equal(notTech.status, 422);
  const missing = await api.patch('/requests/2/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned' });
  assert.equal(missing.status, 422);
  assert.equal(await historyCount(2), 2);
});

test('T42 lifecycle: resolving needs notes', async () => {
  const before = await snapshot();
  for (const notes of [undefined, '', '   ']) {
    const res = await api.patch('/requests/3/status').set('Authorization', t.tech1)
      .send({ version: 1, status: 'Resolved', notes });
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'NOTES_REQUIRED');
  }
  assert.deepEqual(await snapshot(), before);
});

test('T43 lifecycle: the database also refuses Resolved without notes', async () => {
  await assert.rejects(
    pool.query("UPDATE requests SET status = 'Resolved' WHERE id = 3"),
    /check constraint/);
});

test('T44 lifecycle: resolved request is no longer overdue', async () => {
  const res = await api.patch('/requests/3/status').set('Authorization', t.tech1)
    .send({ version: 1, status: 'Resolved', notes: 'Router replaced' });
  assert.equal(res.body.is_overdue, false);
});

test('T45 concurrency: two changes with the same version, only one wins', async () => {
  const [a, b] = await Promise.all([
    api.patch('/requests/1/status').set('Authorization', t.intake).send({ version: 1, status: 'Triaged' }),
    api.patch('/requests/1').set('Authorization', t.intake).send({ version: 1, title: 'Changed' }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(await historyCount(1), 2);
});

// ---------- reassign ----------

test('T46 reassign: coordinator moves an Assigned request to another eligible technician', async () => {
  // request 3 is network, assigned to Kamal (3); Saman (5) also has network
  const res = await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 5 });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'Assigned');
  assert.equal(res.body.assignee_id, 5);
  assert.equal(res.body.version, 2);

  const detail = await api.get('/requests/3').set('Authorization', t.coord);
  const last = detail.body.history.at(-1);
  assert.equal(last.type, 'reassigned');
  assert.deepEqual(last.details, { from: 3, to: 5 });
  assert.equal(last.from_assignee_name, 'Kamal');
  assert.equal(last.to_assignee_name, 'Saman');
  assert.equal(detail.body.assignee_name, 'Saman');
});

test('T47 reassign: the new technician gets the job, the old one loses it', async () => {
  await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 5 });
  assert.equal((await api.get('/requests/3').set('Authorization', t.tech1)).status, 404);
  const old = await api.patch('/requests/3/status').set('Authorization', t.tech1)
    .send({ version: 2, status: 'Resolved', notes: 'done' });
  assert.equal(old.status, 404);
  const saman = await api.patch('/requests/3/status').set('Authorization', t.tech3)
    .send({ version: 2, status: 'Resolved', notes: 'Router replaced' });
  assert.equal(saman.status, 200);
});

test('T48 reassign: refused for the same, an ineligible or an inactive technician', async () => {
  const same = await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 3 });
  assert.equal(same.status, 422);
  assert.equal(same.body.error.code, 'SAME_ASSIGNEE');

  const noSkill = await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 4 }); // Nimal: no network
  assert.equal(noSkill.status, 422);
  assert.equal(noSkill.body.error.code, 'TECHNICIAN_NOT_ELIGIBLE');

  await pool.query('UPDATE users SET active = false WHERE id = 5');
  const inactive = await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 5 });
  assert.equal(inactive.status, 422);
  assert.equal(await historyCount(3), 3);
});

test('T49 reassign: old version is 409, other roles 403, not after Resolved', async () => {
  const stale = await api.patch('/requests/3/status').set('Authorization', t.coord)
    .send({ version: 9, status: 'Assigned', assigneeId: 5 });
  assert.equal(stale.status, 409);
  const intake = await api.patch('/requests/3/status').set('Authorization', t.intake)
    .send({ version: 1, status: 'Assigned', assigneeId: 5 });
  assert.equal(intake.status, 403);
  const closed = await api.patch('/requests/4/status').set('Authorization', t.coord)
    .send({ version: 1, status: 'Assigned', assigneeId: 4 });
  assert.equal(closed.status, 422);
  assert.equal(closed.body.error.code, 'INVALID_TRANSITION');
  assert.equal(await historyCount(3), 3);
});


// ---------- progress notes ----------

test('T50 progress: assigned technician adds a note to the history', async () => {
  const res = await api.post('/requests/3/progress').set('Authorization', t.tech1).send({ note: 'Waiting for a part' });
  assert.equal(res.status, 201);
  const detail = await api.get('/requests/3').set('Authorization', t.tech1);
  assert.equal(detail.body.history.at(-1).note, 'Waiting for a part');
});

test('T51 progress: others, empty notes and other statuses are refused', async () => {
  assert.equal((await api.post('/requests/3/progress').set('Authorization', t.tech2).send({ note: 'x' })).status, 404);
  assert.equal((await api.post('/requests/3/progress').set('Authorization', t.coord).send({ note: 'x' })).status, 403);
  assert.equal((await api.post('/requests/3/progress').set('Authorization', t.tech1).send({ note: ' ' })).status, 400);
  assert.equal((await api.post('/requests/4/progress').set('Authorization', t.tech2).send({ note: 'x' })).status, 422);
});

// ---------- demo clock ----------

test('T52 demo clock: coordinator moves time; others cannot', async () => {
  const later = new Date(NOW.getTime() + 2 * HOUR).toISOString();
  const denied = await api.put('/demo/clock').set('Authorization', t.intake).send({ now: later });
  assert.equal(denied.status, 403);
  const res = await api.put('/demo/clock').set('Authorization', t.coord).send({ now: later });
  assert.equal(res.status, 200);
  assert.equal(res.body.now, later);
  const overdue = await api.get('/requests?overdue=true').set('Authorization', t.intake);
  assert.equal(overdue.body.total, 3);
  const read = await api.get('/demo/clock').set('Authorization', t.tech1);
  assert.equal(read.body.fixed, true);
});
