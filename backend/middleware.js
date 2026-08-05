const jwt = require('jsonwebtoken');
const { getDb } = require('./db');

const SECRET = process.env.JWT_SECRET;
if (!SECRET) { console.error('FATAL: JWT_SECRET not set'); process.exit(1); }

function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Token required' });
  try {
    const payload = jwt.verify(header.replace('Bearer ', ''), SECRET);
    // ponytail: token version check for session revocation
    const user = getDb().query('SELECT token_version FROM users WHERE id = ?').get(payload.id);
    if (!user || user.token_version !== payload.token_version) {
      return res.status(401).json({ error: 'Sesi telah direset. Silakan login ulang.' });
    }
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

function supervisorOnly(req, res, next) {
  if (req.user.role !== 'supervisor') return res.status(403).json({ error: 'Supervisor only' });
  next();
}

function adminOrSupervisor(req, res, next) {
  if (req.user.role !== 'supervisor' && !req.user.is_admin) return res.status(403).json({ error: 'Admin access required' });
  next();
}

module.exports = { auth, supervisorOnly, adminOrSupervisor, SECRET };
