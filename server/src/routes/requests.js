const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { pool, tx } = require('../db');
const { ApiError } = require('../errors');
const { requireAuth, requireRole } = require('../auth');
const { now } = require('../clock');
const {
  CATEGORIES, PRIORITIES, STATUSES, NEXT_STATUS, dueAt, isOverdue,
} = require('../rules');

const router = express.Router();
router.use(requireAuth);   // every request route needs login

const id = z.coerce.number().int().positive();

const createSchema = z.object({
  clientRequestId: z.string().trim().min(1).max(100),
  customerId: id,
  locationId: id,
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
});

// a fingerprint of the details, to spot a repeat with different details
function hashDetails(d) {
  const details = [d.customerId, d.locationId, d.category, d.priority, d.title, d.description];
  return crypto.createHash('sha256').update(JSON.stringify(details)).digest('hex');
}

// add the overdue flag the screens need, hide the internal fingerprint
function withOverdue({ payload_hash, ...request }) {
  return { ...request, is_overdue: isOverdue(request, now()) };
}

// the customer must be active and own the location
async function checkCustomerLocation(db, customerId, locationId) {
  const result = await db.query(
    `SELECT c.status FROM customers c
     JOIN service_locations l ON l.customer_id = c.id
     WHERE c.id = $1 AND l.id = $2`, [customerId, locationId]);
  if (!result.rows[0]) {
    throw new ApiError(422, 'INVALID_LOCATION', 'This location does not belong to the customer');
  }
  if (result.rows[0].status !== 'active') {
    throw new ApiError(422, 'CUSTOMER_UNAVAILABLE', 'Customer not found or inactive');
  }
}

// same clientRequestId: same details give the same request, different details give 409
async function findRepeat(clientRequestId, hash) {
  const result = await pool.query(
    'SELECT * FROM requests WHERE client_request_id = $1', [clientRequestId]);
  const old = result.rows[0];
  if (!old) return null;
  if (old.payload_hash !== hash) {
    throw new ApiError(409, 'IDEMPOTENCY_CONFLICT',
      'This clientRequestId was already used with different details');
  }
  return old;
}

// one history row; always called inside the same transaction as the change
async function addEvent(client, requestId, actorId, event) {
  await client.query(
    `INSERT INTO request_events
       (request_id, actor_id, type, from_status, to_status, note, details, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [requestId, actorId, event.type, event.from || null, event.to || null,
      event.note || null, event.details || null, now()]);
}

router.post('/', requireRole('intake'), async (req, res) => {
  const data = createSchema.parse(req.body || {});
  const hash = hashDetails(data);

  const repeat = await findRepeat(data.clientRequestId, hash);
  if (repeat) return res.status(200).json(withOverdue(repeat));

  await checkCustomerLocation(pool, data.customerId, data.locationId);

  let request;
  try {
    request = await tx(async (client) => {
      const created = now();
      const result = await client.query(
        `INSERT INTO requests (reference, client_request_id, payload_hash, customer_id,
           location_id, category, title, description, priority, created_at, due_at)
         VALUES ('SR-' || $1::int || '-' || lpad(nextval('request_ref_seq')::text, 6, '0'),
           $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [created.getUTCFullYear(), data.clientRequestId, hash, data.customerId,
          data.locationId, data.category, data.title, data.description, data.priority,
          created, dueAt(created, data.priority)]);
      await addEvent(client, result.rows[0].id, req.user.id, { type: 'created', to: 'New' });
      return result.rows[0];
    });
  } catch (err) {
    // two identical sends at the same moment: the second one loses the race
    if (err.code === '23505' && err.constraint === 'requests_client_request_id_key') {
      const old = await findRepeat(data.clientRequestId, hash);
      return res.status(200).json(withOverdue(old));
    }
    throw err;
  }

  res.status(201).json(withOverdue(request));
});

const listSchema = z.object({
  search: z.string().trim().optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// the work queue: oldest deadline first, finished jobs at the end
router.get('/', async (req, res) => {
  const q = listSchema.parse(req.query);
  const where = [];
  const params = [];
  const add = (value) => { params.push(value); return `$${params.length}`; };

  // a technician only sees jobs given to them
  if (req.user.role === 'technician') where.push(`r.assignee_id = ${add(req.user.id)}`);
  if (q.status) where.push(`r.status = ${add(q.status)}`);
  if (q.priority) where.push(`r.priority = ${add(q.priority)}`);
  if (q.search) {
    const s = add(`%${q.search}%`);
    where.push(`(r.reference ILIKE ${s} OR r.title ILIKE ${s} OR c.name ILIKE ${s})`);
  }
  if (q.overdue) {
    // same rule as isOverdue(): open, and strictly past the due time
    const late = `(r.status NOT IN ('Resolved','Closed') AND r.due_at < ${add(now())})`;
    where.push(q.overdue === 'true' ? late : `NOT ${late}`);
  }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';

  // how many requests in each status, with exactly the same filters as the list
  const counts = await pool.query(
    `SELECT r.status, count(*)::int AS n
     FROM requests r JOIN customers c ON c.id = r.customer_id ${filter}
     GROUP BY r.status`, params);
  const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of counts.rows) statusCounts[row.status] = row.n;
  const total = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const rows = await pool.query(
    `SELECT r.*, c.name AS customer_name, u.name AS assignee_name,
       l.label AS location_label, l.address AS location_address
     FROM requests r
     JOIN customers c ON c.id = r.customer_id
     JOIN service_locations l ON l.id = r.location_id
     LEFT JOIN users u ON u.id = r.assignee_id
     ${filter}
     ORDER BY (r.status IN ('Resolved','Closed')), r.due_at, r.id
     LIMIT ${add(q.pageSize)} OFFSET ${add((q.page - 1) * q.pageSize)}`, params);

  res.json({
    items: rows.rows.map(withOverdue), page: q.page, pageSize: q.pageSize, total, statusCounts,
  });
});

// get one request the user may see, or reply 404
async function loadRequest(db, requestId, user, lock = false) {
  const number = id.safeParse(requestId);
  const result = number.success
    ? await db.query(`SELECT * FROM requests WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [number.data])
    : null;
  const request = result?.rows[0];
  // another technician's job looks the same as a missing one
  if (!request || (user.role === 'technician' && request.assignee_id !== user.id)) {
    throw new ApiError(404, 'NOT_FOUND', 'Request not found');
  }
  return request;
}

// the version the screen saw must still be the current one
function checkVersion(request, version) {
  if (request.version !== version) {
    throw new ApiError(409, 'VERSION_CONFLICT',
      'Someone else changed this request. Reload it and try again',
      { currentVersion: request.version });
  }
}

router.get('/:id', async (req, res) => {
  const request = await loadRequest(pool, req.params.id, req.user);
  const extra = await pool.query(
    `SELECT c.name AS customer_name, c.reference AS customer_reference, c.phone AS customer_phone,
       l.label AS location_label, l.address AS location_address, u.name AS assignee_name
     FROM requests r
     JOIN customers c ON c.id = r.customer_id
     JOIN service_locations l ON l.id = r.location_id
     LEFT JOIN users u ON u.id = r.assignee_id
     WHERE r.id = $1`, [request.id]);
  const history = await pool.query(
    `SELECT e.*, u.name AS actor_name, u.role AS actor_role,
       f.name AS from_assignee_name, t.name AS to_assignee_name,
       lf.label AS from_location_label, lt.label AS to_location_label
     FROM request_events e JOIN users u ON u.id = e.actor_id
     -- technician names for assign and reassign rows
     LEFT JOIN users f ON e.type IN ('status_changed', 'reassigned') AND f.id = (e.details->>'from')::int
     LEFT JOIN users t ON e.type IN ('status_changed', 'reassigned') AND t.id = (e.details->>'to')::int
     -- location names for corrections that changed the location
     LEFT JOIN service_locations lf ON e.type = 'updated'
       AND lf.id = (e.details->'locationId'->>'from')::int
     LEFT JOIN service_locations lt ON e.type = 'updated'
       AND lt.id = (e.details->'locationId'->>'to')::int
     WHERE e.request_id = $1 ORDER BY e.created_at, e.id`, [request.id]);
  res.json({ ...withOverdue(request), ...extra.rows[0], history: history.rows });
});

const correctSchema = z.object({
  version: z.number().int(),
  locationId: id.optional(),
  category: z.enum(CATEGORIES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(1).max(5000).optional(),
}).refine((d) => Object.keys(d).length > 1, { message: 'Nothing to change' });

const COLUMNS = { locationId: 'location_id', category: 'category', priority: 'priority',
  title: 'title', description: 'description' };

// fix mistakes in the details, only before a technician is assigned
router.patch('/:id', requireRole('intake'), async (req, res) => {
  const { version, ...fields } = correctSchema.parse(req.body || {});

  const updated = await tx(async (client) => {
    const request = await loadRequest(client, req.params.id, req.user, true);
    checkVersion(request, version);
    if (!['New', 'Triaged'].includes(request.status)) {
      throw new ApiError(422, 'INVALID_STATE', 'Only New or Triaged requests can be corrected');
    }
    if (fields.locationId) await checkCustomerLocation(client, request.customer_id, fields.locationId);

    // keep only real changes, for the history
    const changes = {};
    for (const [key, value] of Object.entries(fields)) {
      if (request[COLUMNS[key]] !== value) changes[key] = { from: request[COLUMNS[key]], to: value };
    }
    if (Object.keys(changes).length === 0) return request;

    const sets = Object.keys(changes).map((key, i) => `${COLUMNS[key]} = $${i + 2}`);
    const values = Object.values(changes).map((c) => c.to);
    // a new priority means a new deadline, still counted from creation
    if (changes.priority) {
      values.push(dueAt(request.created_at, changes.priority.to));
      sets.push(`due_at = $${values.length + 1}`);
    }
    const result = await client.query(
      `UPDATE requests SET ${sets.join(', ')}, version = version + 1
       WHERE id = $1 RETURNING *`, [request.id, ...values]);
    await addEvent(client, request.id, req.user.id, { type: 'updated', details: changes });
    return result.rows[0];
  });

  res.json(withOverdue(updated));
});

const statusSchema = z.object({
  version: z.number().int(),
  status: z.enum(['Triaged', 'Assigned', 'Resolved', 'Closed']),
  assigneeId: id.optional(),
  notes: z.string().trim().max(5000).optional(),
});

// who may move a request INTO each status
const STATUS_ROLE = {
  Triaged: 'intake', Assigned: 'coordinator', Resolved: 'technician', Closed: 'coordinator',
};

router.patch('/:id/status', async (req, res) => {
  const data = statusSchema.parse(req.body || {});
  if (req.user.role !== STATUS_ROLE[data.status]) {
    throw new ApiError(403, 'FORBIDDEN',
      `Only ${STATUS_ROLE[data.status]} can move a request to ${data.status}`);
  }

  const updated = await tx(async (client) => {
    // a technician only finds their own job, so only the assignee can resolve
    const request = await loadRequest(client, req.params.id, req.user, true);
    checkVersion(request, data.version);
    // Assigned -> Assigned is a reassignment to another technician
    const reassign = request.status === 'Assigned' && data.status === 'Assigned';
    if (!reassign && NEXT_STATUS[request.status] !== data.status) {
      throw new ApiError(422, 'INVALID_TRANSITION',
        `A ${request.status} request cannot move to ${data.status}`);
    }

    const sets = ['status = $2'];
    const values = [request.id, data.status];
    const set = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };
    const event = {
      type: reassign ? 'reassigned' : 'status_changed', from: request.status, to: data.status,
    };

    if (data.status === 'Assigned') {
      if (!data.assigneeId) {
        throw new ApiError(422, 'ASSIGNEE_REQUIRED', 'Choose a technician');
      }
      if (reassign && data.assigneeId === request.assignee_id) {
        throw new ApiError(422, 'SAME_ASSIGNEE', 'This technician already has the request');
      }
      // eligible = active technician with the skill for this category
      const tech = await client.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'technician' AND active
           AND $2 = ANY(skills)`, [data.assigneeId, request.category]);
      if (!tech.rows[0]) {
        throw new ApiError(422, 'TECHNICIAN_NOT_ELIGIBLE',
          `This technician is not active or has no ${request.category} skill`);
      }
      set('assignee_id', data.assigneeId);
      event.details = { from: request.assignee_id, to: data.assigneeId };
    }
    if (data.status === 'Resolved') {
      if (!data.notes) {
        throw new ApiError(422, 'NOTES_REQUIRED', 'Resolution notes are required');
      }
      set('resolution_notes', data.notes);
      set('resolved_at', now());
      event.note = data.notes;
    }
    if (data.status === 'Closed') set('closed_at', now());

    const result = await client.query(
      `UPDATE requests SET ${sets.join(', ')}, version = version + 1
       WHERE id = $1 RETURNING *`, values);
    await addEvent(client, request.id, req.user.id, event);
    return result.rows[0];
  });

  res.json(withOverdue(updated));
});

const progressSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

// the assigned technician writes what they did so far
router.post('/:id/progress', requireRole('technician'), async (req, res) => {
  const { note } = progressSchema.parse(req.body || {});
  const event = await tx(async (client) => {
    const request = await loadRequest(client, req.params.id, req.user, true);
    if (request.status !== 'Assigned') {
      throw new ApiError(422, 'INVALID_STATE', 'Progress notes can only be added while Assigned');
    }
    const result = await client.query(
      `INSERT INTO request_events (request_id, actor_id, type, note, created_at)
       VALUES ($1, $2, 'progress_note', $3, $4) RETURNING *`,
      [request.id, req.user.id, note, now()]);
    return result.rows[0];
  });
  res.status(201).json(event);
});

module.exports = router;
