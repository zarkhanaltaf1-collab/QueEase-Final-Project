const jwt = require('jsonwebtoken');
const db = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'queease-fyp-secret-key-2026';
const MIN_SALON_WALLET_PKR = 400;
const COMMISSION_RATE = 0.08;
const ARRIVAL_THRESHOLD_METERS = 150;

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

function logAudit(userId, action, entityType, entityId = null, details = '') {
  try {
    db.prepare(
      'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)'
    ).run(userId || null, action, entityType, entityId, details);
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

function createNotification(io, userId, { bookingId = null, type, title, message }) {
  const res = db
    .prepare(
      'INSERT INTO notifications (user_id, booking_id, type, title, message) VALUES (?, ?, ?, ?, ?)'
    )
    .run(userId, bookingId, type, title, message);

  const notification = db
    .prepare('SELECT * FROM notifications WHERE notification_id = ?')
    .get(res.lastInsertRowid);

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', notification);
  }
  return notification;
}

function signToken(user) {
  return jwt.sign(
    {
      user_id: user.user_id,
      role: user.role,
      email: user.email
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(decoded.user_id);
    if (!user) {
      return res.status(401).json({ error: 'User account not found.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied for your account role.' });
    }
    next();
  };
}

function buildUserProfile(userId) {
  const user = db
    .prepare('SELECT user_id, full_name, email, phone, role, status, created_at FROM users WHERE user_id = ?')
    .get(userId);
  if (!user) return null;

  if (user.role === 'customer') {
    const customer = db.prepare('SELECT * FROM customers WHERE user_id = ?').get(userId);
    const ratingStats = db
      .prepare('SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count FROM reviews WHERE reviewed_user_id = ?')
      .get(userId);
    return { ...user, customer, ratingStats };
  }

  if (user.role === 'salon') {
    const salon = db.prepare('SELECT * FROM salons WHERE user_id = ?').get(userId);
    const wallet = salon ? db.prepare('SELECT * FROM wallets WHERE salon_id = ?').get(salon.salon_id) : null;
    const services = salon
      ? db
          .prepare(
            `SELECT ss.*, s.service_name, s.category, s.description
             FROM salon_services ss
             JOIN services s ON ss.service_id = s.service_id
             WHERE ss.salon_id = ?`
          )
          .all(salon.salon_id)
      : [];
    const ratingStats = db
      .prepare('SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count FROM reviews WHERE reviewed_user_id = ?')
      .get(userId);
    return { ...user, salon, wallet, services, ratingStats };
  }

  if (user.role === 'admin') {
    const admin = db.prepare('SELECT * FROM admins WHERE user_id = ?').get(userId);
    return { ...user, admin };
  }

  return user;
}

module.exports = {
  JWT_SECRET,
  MIN_SALON_WALLET_PKR,
  COMMISSION_RATE,
  ARRIVAL_THRESHOLD_METERS,
  haversineKm,
  logAudit,
  createNotification,
  signToken,
  authMiddleware,
  requireRole,
  buildUserProfile
};
