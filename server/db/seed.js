require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
const { SLA_HOURS, HOUR, dueAt } = require('../src/rules');

const PASSWORD = 'Demo@1234'; // only for these fictional users
const [INTAKE, COORD, KAMAL, NIMAL] = [1, 2, 3, 4]; // user ids

async function addUsers() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const users = [
    ['intake', 'Ishara', 'intake', []],
    ['coord', 'Chamod', 'coordinator', []],
    ['tech1', 'Kamal', 'technician', ['electrical', 'network']],
    ['tech2', 'Nimal', 'technician', ['plumbing', 'hvac']],
    ['tech3', 'Saman', 'technician', ['network', 'plumbing']],
  ];
  for (const [username, name, role, skills] of users) {
    await pool.query(
      `INSERT INTO users (username, name, password_hash, role, skills)
       VALUES ($1, $2, $3, $4, $5)`, [username, name, hash, role, skills]);
  }
}

async function addCustomers(now) {
  const customers = [
    ['Lotus Traders', '+94770000001', 'accounts@lotus.example', ['Head office', 'Warehouse']],
    ['Kandy Clinic', '+94770000002', 'admin@clinic.example', ['Main store']],
    ['Galle Bay Hotel', '+94770000003', 'ops@gallebay.example', ['Front building']],
  ];
  let locationId = 0;
  for (const [i, [name, phone, email, labels]] of customers.entries()) {
    await pool.query(
      `INSERT INTO customers (reference, name, phone, email, created_at)
       VALUES ('CUS-' || lpad(nextval('customer_ref_seq')::text, 5, '0'), $1, $2, $3, $4)`,
      [name, phone, email, now]);
    for (const label of labels) {
      locationId += 1;
      await pool.query(
        'INSERT INTO service_locations (customer_id, label, address) VALUES ($1, $2, $3)',
        [i + 1, label, `${locationId} Sample Road, Sri Lanka`]);
      await pool.query(
        'INSERT INTO contacts (location_id, name, phone) VALUES ($1, $2, $3)',
        [locationId, `${label} contact`, phone]);
    }
  }
}

async function addRequests(now) {
  // client id, customer, location, category, priority, hours left, status, technician, title
  const requests = [
    ['seed-before-due', 1, 1, 'electrical', 'urgent', 1, 'New', null, 'No power'],
    ['seed-exactly-due', 1, 2, 'plumbing', 'normal', 0, 'Triaged', null, 'Water leak'],
    ['seed-after-due', 2, 3, 'network', 'low', -2, 'Assigned', KAMAL, 'Network down'],
    ['seed-closed', 3, 4, 'hvac', 'normal', -10, 'Closed', NIMAL, 'AC not cooling'],
  ];
  for (const [clientId, customer, location, category, priority, left, status, tech, title] of requests) {
    const created = new Date(now.getTime() + (left - SLA_HOURS[priority]) * HOUR);
    const at = (minutes) => new Date(created.getTime() + minutes * 60 * 1000);
    const closed = status === 'Closed';
    const notes = 'Gas refilled and tested';

    const result = await pool.query(
      `INSERT INTO requests (reference, client_request_id, payload_hash, customer_id, location_id,
         category, title, description, priority, status, assignee_id,
         resolution_notes, resolved_at, closed_at, created_at, due_at)
       VALUES ('SR-' || $1::int || '-' || lpad(nextval('request_ref_seq')::text, 6, '0'),
         $2, 'seed', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [created.getUTCFullYear(), clientId, customer, location, category, title,
        `${title} (fictional demo problem)`, priority, status, tech,
        closed ? notes : null, closed ? at(120) : null, closed ? at(150) : null,
        created, dueAt(created, priority)]);

    // who, type, from, to, note, details, minutes after creation
    const history = [
      [INTAKE, 'created', null, 'New', null, null, 0],
      [INTAKE, 'status_changed', 'New', 'Triaged', null, null, 10],
      [COORD, 'status_changed', 'Triaged', 'Assigned', null, { from: null, to: tech }, 20],
      [tech, 'status_changed', 'Assigned', 'Resolved', notes, null, 120],
      [COORD, 'status_changed', 'Resolved', 'Closed', null, null, 150],
    ];
    const last = history.findIndex((h) => h[3] === status);
    for (const [who, type, from, to, note, details, minutes] of history.slice(0, last + 1)) {
      await pool.query(
        `INSERT INTO request_events
           (request_id, actor_id, type, from_status, to_status, note, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [result.rows[0].id, who, type, from, to, note, details, at(minutes)]);
    }
  }
}

async function seed(now = new Date()) {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  await addUsers();
  await addCustomers(now);
  await addRequests(now);
}

module.exports = { seed, PASSWORD };

// runs only with "npm run db:reset", not when the tests load this file
if (require.main === module) {
  seed()
    .then(async () => {
      const result = await pool.query(
        'SELECT reference, title, priority, status FROM requests ORDER BY id');
      console.table(result.rows);
      console.log('Database reset and demo data added');
      await pool.end();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
