const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { pool, tx } = require('../db');
const { ApiError } = require('../errors');
const { requireAuth, requireRole } = require('../auth');
const { now } = require('../clock');
const { CATEGORIES, PRIORITIES, dueAt, isOverdue } = require('../rules');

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

module.exports = router;
