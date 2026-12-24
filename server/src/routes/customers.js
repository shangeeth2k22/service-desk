const express = require('express');
const { z } = require('zod');
const { pool, tx } = require('../db');
const { ApiError } = require('../errors');
const { requireAuth, requireRole } = require('../auth');
const { now } = require('../clock');

const router = express.Router();
router.use(requireAuth);   // every customer route needs login

// "077-123 4567" becomes "+94771234567"
function cleanPhone(phone) {
  return phone.replace(/[\s\-()]/g, '').replace(/^0/, '+94');
}

const customerSchema = z.object({
  name: z.string().trim().min(1),
  phone: z.string().transform(cleanPhone)
    .pipe(z.string().regex(/^\+\d{9,15}$/, 'Invalid phone number')),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  confirmDuplicate: z.boolean().optional(),
});

router.post('/', requireRole('intake'), async (req, res) => {
  const data = customerSchema.parse(req.body || {});

  // warn first, unless the user already confirmed
  if (!data.confirmDuplicate) {
    const found = await pool.query(
      `SELECT id, reference, name, phone, email FROM customers
       WHERE phone = $1 OR email = $2`, [data.phone, data.email]);
    if (found.rowCount > 0) {
      throw new ApiError(409, 'POSSIBLE_DUPLICATE',
        'A customer with this email or phone already exists',
        { duplicates: found.rows });
    }
  }

  const result = await pool.query(
    `INSERT INTO customers (reference, name, phone, email, created_at)
     VALUES ('CUS-' || lpad(nextval('customer_ref_seq')::text, 5, '0'), $1, $2, $3, $4)
     RETURNING *`,
    [data.name, data.phone, data.email, now()]);
  res.status(201).json(result.rows[0]);
});

router.get('/', requireRole('intake', 'coordinator'), async (req, res) => {
  const search = `%${req.query.search || ''}%`;
  const result = await pool.query(
    `SELECT * FROM customers
     WHERE name ILIKE $1 OR reference ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1
     ORDER BY name`, [search]);
  res.json(result.rows);
});

const locationSchema = z.object({
  label: z.string().trim().min(1),
  address: z.string().trim().min(1),
  contact: z.object({
    name: z.string().trim().min(1),
    phone: z.string().transform(cleanPhone)
      .pipe(z.string().regex(/^\+\d{9,15}$/, 'Invalid phone number')),
    email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
  }),
});

// get one customer, or reply 404
async function findCustomer(id) {
  const number = z.coerce.number().int().positive().safeParse(id);
  const result = number.success
    ? await pool.query('SELECT * FROM customers WHERE id = $1', [number.data])
    : null;
  if (!result?.rows[0]) {
    throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
  }
  return result.rows[0];
}

router.get('/:id', requireRole('intake', 'coordinator'), async (req, res) => {
  const customer = await findCustomer(req.params.id);

  const locations = await pool.query(
    'SELECT * FROM service_locations WHERE customer_id = $1 ORDER BY id',
    [customer.id]);
  const contacts = await pool.query(
    `SELECT c.* FROM contacts c
     JOIN service_locations l ON l.id = c.location_id
     WHERE l.customer_id = $1 ORDER BY c.id`, [customer.id]);

  res.json({
    ...customer,
    locations: locations.rows.map((location) => ({
      ...location,
      contacts: contacts.rows.filter((c) => c.location_id === location.id),
    })),
  });
});

router.post('/:id/locations', requireRole('intake'), async (req, res) => {
  const customer = await findCustomer(req.params.id);
  if (customer.status !== 'active') {
    throw new ApiError(422, 'CUSTOMER_UNAVAILABLE', 'Customer not found or inactive');
  }
  const data = locationSchema.parse(req.body || {});

  // location and contact are saved together, or not at all
  const location = await tx(async (client) => {
    const added = await client.query(
      `INSERT INTO service_locations (customer_id, label, address)
       VALUES ($1, $2, $3) RETURNING *`,
      [customer.id, data.label, data.address]);
    const { name, phone, email } = data.contact;
    const contact = await client.query(
      `INSERT INTO contacts (location_id, name, phone, email)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [added.rows[0].id, name, phone, email]);
    return { ...added.rows[0], contacts: contact.rows };
  });

  res.status(201).json(location);
});

// never removes the row, so service history is kept
router.delete('/:id', requireRole('intake'), async (req, res) => {
  const customer = await findCustomer(req.params.id);
  const result = await pool.query(
    "UPDATE customers SET status = 'inactive' WHERE id = $1 RETURNING *",
    [customer.id]);
  res.json(result.rows[0]);
});

module.exports = router;