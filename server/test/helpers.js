// shared setup for every test file: a separate test database and a stopped clock
require('dotenv').config({ quiet: true, path: require('path').join(__dirname, '..', '.env') });
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  || 'postgres://app:app@localhost:5433/servicedesk_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEMO_CLOCK = 'true';

const supertest = require('supertest');
const app = require('../src/app');
const { pool } = require('../src/db');
const { seed, PASSWORD } = require('../db/seed');
const { setNow } = require('../src/clock');

// every test file starts from the same data at the same time
const NOW = new Date('2026-06-01T08:00:00.000Z');
const api = supertest(app);

async function reset() {
  setNow(NOW);
  await seed(NOW);
}

// log in and return the "Authorization" header value
async function login(username) {
  const res = await api.post('/auth/login').send({ username, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${username}`);
  return `Bearer ${res.body.token}`;
}

async function tokens() {
  return {
    intake: await login('intake'),
    coord: await login('coord'),
    tech1: await login('tech1'),   // Kamal: electrical, network
    tech2: await login('tech2'),   // Nimal: plumbing, hvac
    tech3: await login('tech3'),   // Saman: network, plumbing
  };
}

// a valid new request body; change any field with overrides
const newRequest = (overrides = {}) => ({
  clientRequestId: `test-${Math.random()}`,
  customerId: 1,
  locationId: 1,
  category: 'electrical',
  priority: 'normal',
  title: 'Socket sparks',
  description: 'The socket near the door sparks',
  ...overrides,
});

module.exports = { api, pool, reset, login, tokens, newRequest, NOW, setNow };
