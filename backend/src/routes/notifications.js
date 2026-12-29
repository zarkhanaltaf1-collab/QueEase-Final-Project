const express = require('express');
const db = require('../db');
const { authMiddleware, logAudit } = require('../utils');

const router = express.Router();

router.get('/notifications', authMiddleware, (req, res) => {
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 50')
    .all(req.user.user_id);
  const unreadCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user.user_id).cnt;

  res.json({ notifications, unread_count: unreadCount });
});

router.patch('/notifications/:id/read', authMiddleware, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?').run(
    Number(req.params.id),
    req.user.user_id
  );
  res.json({ success: true });
});

router.patch('/notifications/read-all', authMiddleware, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.user_id);
  res.json({ success: true });
});

// Complaints submission & listing (for Customer & Salon -> Admin handles in FR-18)
router.post('/complaints', authMiddleware, (req, res) => {
  const { booking_id = null, subject, description } = req.body;
  if (!subject || !subject.trim() || !description || !description.trim()) {
    return res.status(400).json({ error: 'Subject and description are required.' });
  }

  const ins = db
    .prepare(
      'INSERT INTO complaints (booking_id, submitted_by_user_id, subject, description) VALUES (?, ?, ?, ?)'
    )
    .run(booking_id ? Number(booking_id) : null, req.user.user_id, subject.trim(), description.trim());

  logAudit(req.user.user_id, 'COMPLAINT_SUBMITTED', 'complaint', Number(ins.lastInsertRowid), subject.trim());
  const complaint = db.prepare('SELECT * FROM complaints WHERE complaint_id = ?').get(ins.lastInsertRowid);
  res.status(201).json({ complaint });
});

router.get('/complaints/mine', authMiddleware, (req, res) => {
  const complaints = db
    .prepare('SELECT * FROM complaints WHERE submitted_by_user_id = ? ORDER BY complaint_id DESC')
    .all(req.user.user_id);
  res.json({ complaints });
});

module.exports = router;
