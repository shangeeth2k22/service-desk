const express = require('express');
const { z } = require('zod');
const { requireAuth, requireRole } = require('../auth');
const { now, setNow, isFixed } = require('../clock');

// only mounted when DEMO_CLOCK=true, so it does not exist in normal use
const router = express.Router();
router.use(requireAuth);

const clockSchema = z.object({
  now: z.iso.datetime({ offset: true }).nullable(), // null goes back to the real time
});

const reply = (res) => res.json({ now: now().toISOString(), fixed: isFixed() });

router.get('/clock', (req, res) => reply(res));

// lets the coordinator show an overdue request without waiting hours
router.put('/clock', requireRole('coordinator'), (req, res) => {
  const data = clockSchema.parse(req.body || {});
  setNow(data.now ? new Date(data.now) : null);
  reply(res);
});

module.exports = router;
