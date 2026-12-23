const express = require('express');
const { pool } = require('../db');
const { requireAuth } = require('../auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, name, skills FROM users
     WHERE role = 'technician' AND active ORDER BY name`);
  res.json(result.rows);
});

module.exports = router;