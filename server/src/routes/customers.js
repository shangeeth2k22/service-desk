const express = require('express');
const { z } = require('zod');
const { pool } = require('../db');
const { ApiError } = require('../errors');
const { requireAuth, requireRole } = require('../auth');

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
    [data.name, data.phone, data.email, new Date()]);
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

module.exports = router;