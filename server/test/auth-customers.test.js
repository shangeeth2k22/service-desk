const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { api, pool, reset, tokens, newRequest } = require('./helpers');

let t;
before(async () => {
  await reset();
  t = await tokens();
});
after(() => pool.end());

test('T06 login: right password gives a token and the role', async () => {
  const res = await api.post('/auth/login').send({ username: 'coord', password: 'Demo@1234' });
  assert.equal(res.status, 200);
  assert.ok(res.body.token);
  assert.equal(res.body.user.role, 'coordinator');
});

test('T07 login: wrong password is 401', async () => {
  const res = await api.post('/auth/login').send({ username: 'coord', password: 'nope' });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'BAD_CREDENTIALS');
});

test('T08 auth: no token or a bad token is 401', async () => {
  assert.equal((await api.get('/requests')).status, 401);
  assert.equal((await api.get('/requests').set('Authorization', 'Bearer abc')).status, 401);
});

test('T09 roles: technician cannot see customers (403)', async () => {
  const res = await api.get('/customers').set('Authorization', t.tech1);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
});

test('T10 errors: bad JSON gives the standard error shape', async () => {
  const res = await api.post('/auth/login').set('Content-Type', 'application/json').send('{bad');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'BAD_JSON');
});

test('T11 technicians: list with skills for logged-in users', async () => {
  const res = await api.get('/technicians').set('Authorization', t.coord);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((x) => x.name), ['Kamal', 'Nimal', 'Saman']);
});

test('T12 customers: create gives a reference and a clean phone', async () => {
  const res = await api.post('/customers').set('Authorization', t.intake)
    .send({ name: 'Matara Mart', phone: '077-555 0101', email: 'Shop@Matara.example' });
  assert.equal(res.status, 201);
  assert.match(res.body.reference, /^CUS-\d{5}$/);
  assert.equal(res.body.phone, '+94775550101');
  assert.equal(res.body.email, 'shop@matara.example');
});

test('T13 customers: invalid input is 400 with field details', async () => {
  const res = await api.post('/customers').set('Authorization', t.intake)
    .send({ name: '', phone: 'abc', email: 'not-an-email' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.deepEqual(res.body.error.details.map((d) => d.field).sort(), ['email', 'name', 'phone']);
});

test('T14 customers: same phone or email warns (409), confirm saves', async () => {
  const body = { name: 'Lotus Two', phone: '0770000001', email: 'new@lotus.example' };
  const warn = await api.post('/customers').set('Authorization', t.intake).send(body);
  assert.equal(warn.status, 409);
  assert.equal(warn.body.error.code, 'POSSIBLE_DUPLICATE');
  assert.equal(warn.body.error.details.duplicates[0].name, 'Lotus Traders');

  const saved = await api.post('/customers').set('Authorization', t.intake)
    .send({ ...body, confirmDuplicate: true });
  assert.equal(saved.status, 201);
});

test('T15 customers: search by name, reference, phone or email', async () => {
  const res = await api.get('/customers?search=clinic').set('Authorization', t.coord);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((c) => c.name), ['Kandy Clinic']);
});

test('T16 customers: detail shows locations with contacts; unknown id is 404', async () => {
  const res = await api.get('/customers/1').set('Authorization', t.intake);
  assert.equal(res.status, 200);
  assert.equal(res.body.locations.length, 2);
  assert.equal(res.body.locations[0].contacts.length, 1);
  assert.equal((await api.get('/customers/999').set('Authorization', t.intake)).status, 404);
  assert.equal((await api.get('/customers/abc').set('Authorization', t.intake)).status, 404);
});

test('T17 customers: add a location with its contact', async () => {
  const res = await api.post('/customers/2/locations').set('Authorization', t.intake)
    .send({ label: 'Branch', address: '5 Hill Street, Kandy', contact: { name: 'Ruwan', phone: '0711234567' } });
  assert.equal(res.status, 201);
  assert.equal(res.body.contacts[0].phone, '+94711234567');
});

test('T18 customers: make inactive keeps the row; no new requests for them', async () => {
  const res = await api.delete('/customers/3').set('Authorization', t.intake);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'inactive');

  const created = await api.post('/requests').set('Authorization', t.intake)
    .send(newRequest({ customerId: 3, locationId: 4 }));
  assert.equal(created.status, 422);
  assert.equal(created.body.error.code, 'CUSTOMER_UNAVAILABLE');

  const loc = await api.post('/customers/3/locations').set('Authorization', t.intake)
    .send({ label: 'X', address: 'Y', contact: { name: 'Z', phone: '0711234567' } });
  assert.equal(loc.status, 422);
});
