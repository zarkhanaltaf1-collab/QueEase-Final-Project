const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authMiddleware, signToken, buildUserProfile, logAudit } = require('../utils');

const router = express.Router();

router.post('/register', (req, res) => {
  try {
    const {
      full_name,
      email,
      password,
      phone,
      role,
      address = '',
      latitude = 31.5105,
      longitude = 74.3487,
      salon_name = ''
    } = req.body;

    if (!full_name || !email || !password || !phone || !role) {
      return res.status(400).json({ error: 'All required fields must be filled.' });
    }
    if (!['customer', 'salon'].includes(role)) {
      return res.status(400).json({ error: 'Role must be customer or salon.' });
    }
    if (role === 'salon' && !salon_name.trim()) {
      return res.status(400).json({ error: 'Salon name is required for salon registration.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = db.prepare('SELECT user_id FROM users WHERE email = ?').get(email.trim().toLowerCase());
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const password_hash = bcrypt.hashSync(password, 10);
    const userRes = db
      .prepare('INSERT INTO users (full_name, email, password_hash, phone, role) VALUES (?, ?, ?, ?, ?)')
      .run(full_name.trim(), email.trim().toLowerCase(), password_hash, phone.trim(), role);

    const userId = Number(userRes.lastInsertRowid);

    if (role === 'customer') {
      db.prepare('INSERT INTO customers (user_id, address, latitude, longitude) VALUES (?, ?, ?, ?)').run(
        userId,
        address.trim() || 'Lahore, Pakistan',
        Number(latitude) || 31.5105,
        Number(longitude) || 74.3487
      );
    } else {
      const salonRes = db
        .prepare(
          "INSERT INTO salons (user_id, salon_name, address, latitude, longitude, approval_status) VALUES (?, ?, ?, ?, ?, 'approved')"
        )
        .run(
          userId,
          salon_name.trim(),
          address.trim() || 'Gulberg, Lahore',
          Number(latitude) || 31.5122,
          Number(longitude) || 74.3514
        );
      const salonId = Number(salonRes.lastInsertRowid);
      db.prepare('INSERT INTO wallets (salon_id, balance) VALUES (?, 0)').run(salonId);

      // Attach default grooming services to new salon
      const services = db.prepare('SELECT service_id, default_price FROM services').all();
      const insertSalonService = db.prepare(
        'INSERT INTO salon_services (salon_id, service_id, salon_price, duration_minutes, is_available) VALUES (?, ?, ?, 30, 1)'
      );
      for (const s of services) {
        insertSalonService.run(salonId, s.service_id, s.default_price);
      }
    }

    logAudit(userId, 'USER_REGISTERED', 'user', userId, `Registered as ${role}`);
    const profile = buildUserProfile(userId);
    const token = signToken(profile);
    res.status(201).json({ token, user: profile });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Your account is suspended. Contact admin.' });
    }

    logAudit(user.user_id, 'USER_LOGIN', 'user', user.user_id, `Logged in (${user.role})`);
    const profile = buildUserProfile(user.user_id);
    const token = signToken(profile);
    res.json({ token, user: profile });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.get('/me', authMiddleware, (req, res) => {
  const profile = buildUserProfile(req.user.user_id);
  res.json({ user: profile });
});

router.put('/profile', authMiddleware, (req, res) => {
  try {
    const { full_name, phone, address, latitude, longitude, salon_name, services } = req.body;

    db.prepare('UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone) WHERE user_id = ?').run(
      full_name ? full_name.trim() : null,
      phone ? phone.trim() : null,
      req.user.user_id
    );

    if (req.user.role === 'customer') {
      db.prepare(
        `UPDATE customers
         SET address = COALESCE(?, address),
             latitude = COALESCE(?, latitude),
             longitude = COALESCE(?, longitude)
         WHERE user_id = ?`
      ).run(
        address !== undefined ? address.trim() : null,
        latitude !== undefined ? Number(latitude) : null,
        longitude !== undefined ? Number(longitude) : null,
        req.user.user_id
      );
    } else if (req.user.role === 'salon') {
      db.prepare(
        `UPDATE salons
         SET salon_name = COALESCE(?, salon_name),
             address = COALESCE(?, address),
             latitude = COALESCE(?, latitude),
             longitude = COALESCE(?, longitude)
         WHERE user_id = ?`
      ).run(
        salon_name ? salon_name.trim() : null,
        address !== undefined ? address.trim() : null,
        latitude !== undefined ? Number(latitude) : null,
        longitude !== undefined ? Number(longitude) : null,
        req.user.user_id
      );

      if (Array.isArray(services)) {
        const salon = db.prepare('SELECT salon_id FROM salons WHERE user_id = ?').get(req.user.user_id);
        const upsert = db.prepare(
          `INSERT INTO salon_services (salon_id, service_id, salon_price, duration_minutes, is_available)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(salon_id, service_id) DO UPDATE SET
             salon_price = excluded.salon_price,
             duration_minutes = excluded.duration_minutes,
             is_available = excluded.is_available`
        );
        for (const item of services) {
          upsert.run(
            salon.salon_id,
            Number(item.service_id),
            Number(item.salon_price),
            Number(item.duration_minutes || 30),
            item.is_available ? 1 : 0
          );
        }
      }
    }

    logAudit(req.user.user_id, 'PROFILE_UPDATED', 'user', req.user.user_id, 'Updated profile details');
    res.json({ user: buildUserProfile(req.user.user_id) });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Could not update profile.' });
  }
});

module.exports = router;
