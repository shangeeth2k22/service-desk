const jwt = require('jsonwebtoken');
const { pool } = require('./db');
const { ApiError } = require('./errors');

// is the user logged in?
async function requireAuth(req, res, next) {
  const [type, token] = (req.headers.authorization || '').split(' ');
  let data;
  try {
    if (type !== 'Bearer') throw new Error('no token');
    data = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in');
  }

  const result = await pool.query(
    'SELECT id, name, role FROM users WHERE id = $1 AND active', [data.id]);
  if (!result.rows[0]) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in');
  }
  req.user = result.rows[0];
  next();
}

// does the user have an allowed role?
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      throw new ApiError(403, 'FORBIDDEN', `Only ${roles.join(' or ')} can do this`);
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };