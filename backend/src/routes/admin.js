const express = require('express');
const db = require('../db');
const { authMiddleware, requireRole, logAudit, createNotification } = require('../utils');

const router = express.Router();

router.use(authMiddleware, requireRole('admin'));

// FR-18: Admin full overview
router.get('/overview', (req, res) => {
  const stats = {
    total_customers: db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer'").get().cnt,
    total_salons: db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'salon'").get().cnt,
    total_bookings: db.prepare('SELECT COUNT(*) AS cnt FROM bookings').get().cnt,
    completed_bookings: db.prepare("SELECT COUNT(*) AS cnt FROM bookings WHERE status = 'completed'").get().cnt,
    total_commissions_pkr: db
      .prepare("SELECT COALESCE(SUM(commission_amount), 0) AS total FROM commissions WHERE status = 'deducted'")
      .get().total,
    open_complaints: db.prepare("SELECT COUNT(*) AS cnt FROM complaints WHERE status != 'resolved'").get().cnt
  };

  const customers = db
    .prepare(
      `SELECT u.user_id, u.full_name, u.email, u.phone, u.status, u.created_at,
              c.customer_id, c.address,
              (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.customer_id) AS bookings_count
       FROM users u
       JOIN customers c ON u.user_id = c.user_id
       ORDER BY u.user_id DESC`
    )
    .all();

  const salons = db
    .prepare(
      `SELECT u.user_id, u.full_name, u.email, u.phone, u.status, u.created_at,
              s.salon_id, s.salon_name, s.address, s.approval_status,
              w.balance AS wallet_balance,
              (SELECT COUNT(*) FROM bookings b WHERE b.salon_id = s.salon_id) AS bookings_count
       FROM users u
       JOIN salons s ON u.user_id = s.user_id
       LEFT JOIN wallets w ON s.salon_id = w.salon_id
       ORDER BY u.user_id DESC`
    )
    .all();

  const bookings = db
    .prepare(
      `SELECT b.*, svc.service_name, cu.full_name AS customer_name, sal.salon_name,
              com.commission_amount, com.status AS commission_status
       FROM bookings b
       JOIN service_requests sr ON b.request_id = sr.request_id
       JOIN services svc ON sr.service_id = svc.service_id
       JOIN customers c ON b.customer_id = c.customer_id
       JOIN users cu ON c.user_id = cu.user_id
       JOIN salons sal ON b.salon_id = sal.salon_id
       LEFT JOIN commissions com ON b.booking_id = com.booking_id
       ORDER BY b.booking_id DESC`
    )
    .all();

  const transactions = db
    .prepare(
      `SELECT wt.*, sal.salon_name
       FROM wallet_transactions wt
       JOIN wallets w ON wt.wallet_id = w.wallet_id
       JOIN salons sal ON w.salon_id = sal.salon_id
       ORDER BY wt.transaction_id DESC LIMIT 100`
    )
    .all();

  const commissions = db
    .prepare(
      `SELECT com.*, b.final_price, sal.salon_name, svc.service_name
       FROM commissions com
       JOIN bookings b ON com.booking_id = b.booking_id
       JOIN salons sal ON b.salon_id = sal.salon_id
       JOIN service_requests sr ON b.request_id = sr.request_id
       JOIN services svc ON sr.service_id = svc.service_id
       ORDER BY com.commission_id DESC`
    )
    .all();

  const complaints = db
    .prepare(
      `SELECT cp.*, u.full_name AS submitted_by_name, u.role AS submitted_by_role
       FROM complaints cp
       JOIN users u ON cp.submitted_by_user_id = u.user_id
       ORDER BY cp.complaint_id DESC`
    )
    .all();

  const auditLogs = db
    .prepare(
      `SELECT al.*, u.full_name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.user_id
       ORDER BY al.log_id DESC LIMIT 100`
    )
    .all();

  res.json({ stats, customers, salons, bookings, transactions, commissions, complaints, auditLogs });
});

// Suspend or reactivate user account
router.patch('/users/:userId/status', (req, res) => {
  const userId = Number(req.params.userId);
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  if (userId === req.user.user_id) {
    return res.status(400).json({ error: 'You cannot suspend your own admin account.' });
  }

  db.prepare('UPDATE users SET status = ? WHERE user_id = ?').run(status, userId);
  logAudit(req.user.user_id, 'ADMIN_USER_STATUS', 'user', userId, `Status changed to ${status}`);
  res.json({ success: true });
});

// Verify / approve / reject salon account
router.patch('/salons/:salonId/approval', (req, res) => {
  const salonId = Number(req.params.salonId);
  const { approval_status } = req.body;
  if (!['pending', 'approved', 'rejected'].includes(approval_status)) {
    return res.status(400).json({ error: 'Invalid approval status.' });
  }

  db.prepare('UPDATE salons SET approval_status = ? WHERE salon_id = ?').run(approval_status, salonId);
  const salon = db.prepare('SELECT user_id, salon_name FROM salons WHERE salon_id = ?').get(salonId);
  const io = req.app.get('io');
  if (salon) {
    createNotification(io, salon.user_id, {
      type: 'salon_approval',
      title: 'Salon Verification Updated',
      message: `${salon.salon_name} verification status is now: ${approval_status}.`
    });
  }
  logAudit(req.user.user_id, 'ADMIN_SALON_APPROVAL', 'salon', salonId, `Approval: ${approval_status}`);
  res.json({ success: true });
});

// Resolve / update complaint
router.patch('/complaints/:complaintId', (req, res) => {
  const complaintId = Number(req.params.complaintId);
  const { status, resolution = '' } = req.body;
  if (!['open', 'in_review', 'resolved'].includes(status)) {
    return res.status(400).json({ error: 'Invalid complaint status.' });
  }

  const admin = db.prepare('SELECT admin_id FROM admins WHERE user_id = ?').get(req.user.user_id);
  db.prepare(
    'UPDATE complaints SET status = ?, resolution = ?, assigned_admin_id = ? WHERE complaint_id = ?'
  ).run(status, resolution.trim(), admin ? admin.admin_id : null, complaintId);

  logAudit(req.user.user_id, 'ADMIN_COMPLAINT_UPDATED', 'complaint', complaintId, `Status: ${status}`);
  res.json({ success: true });
});

// Generate structured CSV report
router.get('/report', (req, res) => {
  const rows = db
    .prepare(
      `SELECT b.booking_id, b.created_at, cu.full_name AS customer, sal.salon_name AS salon,
              svc.service_name, b.final_price, b.status,
              COALESCE(com.commission_amount, 0) AS commission_pkr
       FROM bookings b
       JOIN customers c ON b.customer_id = c.customer_id
       JOIN users cu ON c.user_id = cu.user_id
       JOIN salons sal ON b.salon_id = sal.salon_id
       JOIN service_requests sr ON b.request_id = sr.request_id
       JOIN services svc ON sr.service_id = svc.service_id
       LEFT JOIN commissions com ON b.booking_id = com.booking_id
       ORDER BY b.booking_id DESC`
    )
    .all();

  const header = 'Booking ID,Created At,Customer,Salon,Service,Final Price (PKR),Status,8% Commission (PKR)';
  const csvLines = rows.map((r) =>
    [
      r.booking_id,
      `"${r.created_at}"`,
      `"${r.customer.replace(/"/g, '""')}"`,
      `"${r.salon.replace(/"/g, '""')}"`,
      `"${r.service_name.replace(/"/g, '""')}"`,
      r.final_price,
      r.status,
      r.commission_pkr
    ].join(',')
  );

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="queease-report.csv"');
  res.send([header, ...csvLines].join('\n'));
});

module.exports = router;
