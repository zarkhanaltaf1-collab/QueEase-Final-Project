const express = require('express');
const db = require('../db');
const { authMiddleware, requireRole, logAudit, MIN_SALON_WALLET_PKR } = require('../utils');

const router = express.Router();

// FR-13: Salon wallet details, transaction ledger, and commissions
router.get('/', authMiddleware, requireRole('salon'), (req, res) => {
  const salon = db.prepare('SELECT salon_id, salon_name FROM salons WHERE user_id = ?').get(req.user.user_id);
  const wallet = db.prepare('SELECT * FROM wallets WHERE salon_id = ?').get(salon.salon_id);

  const transactions = db
    .prepare('SELECT * FROM wallet_transactions WHERE wallet_id = ? ORDER BY transaction_id DESC')
    .all(wallet.wallet_id);

  const commissions = db
    .prepare(
      `SELECT c.*, b.final_price, svc.service_name
       FROM commissions c
       JOIN bookings b ON c.booking_id = b.booking_id
       JOIN service_requests sr ON b.request_id = sr.request_id
       JOIN services svc ON sr.service_id = svc.service_id
       WHERE b.salon_id = ?
       ORDER BY c.commission_id DESC`
    )
    .all(salon.salon_id);

  const earningsSummary = db
    .prepare(
      `SELECT COALESCE(SUM(final_price), 0) AS gross_earnings, COUNT(*) AS completed_count
       FROM bookings WHERE salon_id = ? AND status = 'completed'`
    )
    .get(salon.salon_id);

  res.json({
    wallet,
    min_required_balance: MIN_SALON_WALLET_PKR,
    transactions,
    commissions,
    earningsSummary
  });
});

// FR-13: Top up salon wallet via JazzCash or EasyPaisa
router.post('/topup', authMiddleware, requireRole('salon'), (req, res) => {
  try {
    const { amount, payment_method, account_number = '', reference_no = '' } = req.body;
    const numAmount = Number(amount);

    if (!numAmount || numAmount < 100) {
      return res.status(400).json({ error: 'Minimum top-up amount is PKR 100.' });
    }
    if (!['JazzCash', 'EasyPaisa'].includes(payment_method)) {
      return res.status(400).json({ error: 'Select JazzCash or EasyPaisa as payment method.' });
    }
    if (!account_number.trim()) {
      return res.status(400).json({ error: `Enter your ${payment_method} mobile account number.` });
    }

    const salon = db.prepare('SELECT salon_id FROM salons WHERE user_id = ?').get(req.user.user_id);
    const wallet = db.prepare('SELECT * FROM wallets WHERE salon_id = ?').get(salon.salon_id);

    const newBalance = Number((wallet.balance + numAmount).toFixed(2));
    const ref = reference_no.trim() || `${payment_method.slice(0, 2).toUpperCase()}-${Date.now().toString().slice(-6)}`;

    db.prepare("UPDATE wallets SET balance = ?, updated_at = datetime('now') WHERE wallet_id = ?").run(
      newBalance,
      wallet.wallet_id
    );

    const tx = db
      .prepare(
        `INSERT INTO wallet_transactions (wallet_id, type, payment_method, reference_no, amount, balance_after)
         VALUES (?, 'topup', ?, ?, ?, ?)`
      )
      .run(wallet.wallet_id, payment_method, `${ref} (${account_number.trim()})`, numAmount, newBalance);

    logAudit(req.user.user_id, 'WALLET_TOPUP', 'wallet', wallet.wallet_id, `${payment_method} PKR ${numAmount}`);

    const updatedWallet = db.prepare('SELECT * FROM wallets WHERE wallet_id = ?').get(wallet.wallet_id);
    const transaction = db
      .prepare('SELECT * FROM wallet_transactions WHERE transaction_id = ?')
      .get(tx.lastInsertRowid);

    res.status(201).json({ wallet: updatedWallet, transaction });
  } catch (err) {
    console.error('Wallet topup error:', err);
    res.status(500).json({ error: 'Top-up failed.' });
  }
});

module.exports = router;
