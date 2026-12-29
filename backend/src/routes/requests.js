const express = require('express');
const db = require('../db');
const {
  authMiddleware,
  requireRole,
  haversineKm,
  createNotification,
  logAudit,
  MIN_SALON_WALLET_PKR
} = require('../utils');

const router = express.Router();

// Public catalog of grooming services
router.get('/services', (req, res) => {
  const services = db.prepare('SELECT * FROM services ORDER BY service_id ASC').all();
  res.json({ services });
});

// Nearby approved salons (FR-04)
router.get('/salons/nearby', authMiddleware, (req, res) => {
  const lat = Number(req.query.lat) || 31.5105;
  const lng = Number(req.query.lng) || 74.3487;
  const radiusKm = Number(req.query.radius_km) || 25;

  const salons = db
    .prepare(
      `SELECT s.*, u.full_name AS owner_name, u.phone, w.balance AS wallet_balance,
              (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.reviewed_user_id = u.user_id) AS avg_rating,
              (SELECT COUNT(*) FROM reviews r WHERE r.reviewed_user_id = u.user_id) AS review_count
       FROM salons s
       JOIN users u ON s.user_id = u.user_id
       LEFT JOIN wallets w ON s.salon_id = w.salon_id
       WHERE s.approval_status = 'approved' AND u.status = 'active'`
    )
    .all()
    .map((s) => ({
      ...s,
      distance_km: haversineKm(lat, lng, s.latitude, s.longitude)
    }))
    .filter((s) => s.distance_km <= radiusKm)
    .sort((a, b) => a.distance_km - b.distance_km);

  res.json({ salons });
});

// FR-03, FR-04, FR-05, US-01: Customer creates a service request & broadcasts to nearby salons
router.post('/requests', authMiddleware, requireRole('customer'), (req, res) => {
  try {
    const { service_id, proposed_budget, notes = '', address = '', latitude, longitude } = req.body;
    if (!service_id || !proposed_budget || Number(proposed_budget) <= 0) {
      return res.status(400).json({ error: 'Please select a service and enter a valid budget (PKR).' });
    }

    const customer = db.prepare('SELECT * FROM customers WHERE user_id = ?').get(req.user.user_id);
    if (!customer) return res.status(404).json({ error: 'Customer profile not found.' });

    const service = db.prepare('SELECT * FROM services WHERE service_id = ?').get(Number(service_id));
    if (!service) return res.status(404).json({ error: 'Selected service not found.' });

    const reqLat = latitude !== undefined ? Number(latitude) : customer.latitude;
    const reqLng = longitude !== undefined ? Number(longitude) : customer.longitude;
    const reqAddr = address.trim() || customer.address || 'Lahore, Pakistan';

    const insertReq = db
      .prepare(
        `INSERT INTO service_requests (customer_id, service_id, proposed_budget, notes, address, latitude, longitude, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
      )
      .run(customer.customer_id, service.service_id, Number(proposed_budget), notes.trim(), reqAddr, reqLat, reqLng);

    const requestId = Number(insertReq.lastInsertRowid);

    // Find nearby approved active salons (within 25 km, or fallback to all approved salons if none within 25 km)
    const allSalons = db
      .prepare(
        `SELECT s.*, u.user_id AS salon_user_id
         FROM salons s
         JOIN users u ON s.user_id = u.user_id
         WHERE s.approval_status = 'approved' AND u.status = 'active'`
      )
      .all()
      .map((s) => ({
        ...s,
        distance_km: haversineKm(reqLat, reqLng, s.latitude, s.longitude)
      }))
      .sort((a, b) => a.distance_km - b.distance_km);

    let nearbySalons = allSalons.filter((s) => s.distance_km <= 25);
    if (nearbySalons.length === 0) nearbySalons = allSalons;

    const io = req.app.get('io');
    const insertBroadcast = db.prepare(
      "INSERT INTO request_broadcasts (request_id, salon_id, distance_km, delivery_status) VALUES (?, ?, ?, 'sent')"
    );

    for (const salon of nearbySalons) {
      insertBroadcast.run(requestId, salon.salon_id, salon.distance_km);
      createNotification(io, salon.salon_user_id, {
        type: 'new_request',
        title: 'New Grooming Request Nearby',
        message: `${req.user.full_name} requested ${service.service_name} for PKR ${Number(proposed_budget)} (${salon.distance_km} km away).`
      });
      if (io) {
        io.to(`user:${salon.salon_user_id}`).emit('request:new', {
          request_id: requestId,
          service_name: service.service_name,
          proposed_budget: Number(proposed_budget),
          distance_km: salon.distance_km
        });
      }
    }

    logAudit(req.user.user_id, 'REQUEST_CREATED', 'service_request', requestId, `Budget PKR ${proposed_budget}, broadcasted to ${nearbySalons.length} salons`);

    const created = db
      .prepare(
        `SELECT sr.*, s.service_name, s.category
         FROM service_requests sr
         JOIN services s ON sr.service_id = s.service_id
         WHERE sr.request_id = ?`
      )
      .get(requestId);

    res.status(201).json({ request: created, broadcasts_count: nearbySalons.length });
  } catch (err) {
    console.error('Create request error:', err);
    res.status(500).json({ error: 'Could not create service request.' });
  }
});

// Customer's service requests & received salon offers
router.get('/requests/mine', authMiddleware, requireRole('customer'), (req, res) => {
  const customer = db.prepare('SELECT customer_id FROM customers WHERE user_id = ?').get(req.user.user_id);
  const requests = db
    .prepare(
      `SELECT sr.*, s.service_name, s.category
       FROM service_requests sr
       JOIN services s ON sr.service_id = s.service_id
       WHERE sr.customer_id = ?
       ORDER BY sr.request_id DESC`
    )
    .all(customer.customer_id);

  const getOffers = db.prepare(
    `SELECT o.*, sal.salon_name, sal.address AS salon_address, sal.latitude AS salon_lat, sal.longitude AS salon_lng,
            u.user_id AS salon_user_id,
            rb.distance_km,
            (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.reviewed_user_id = u.user_id) AS avg_rating,
            (SELECT COUNT(*) FROM reviews r WHERE r.reviewed_user_id = u.user_id) AS review_count
     FROM offers o
     JOIN salons sal ON o.salon_id = sal.salon_id
     JOIN users u ON sal.user_id = u.user_id
     LEFT JOIN request_broadcasts rb ON rb.request_id = o.request_id AND rb.salon_id = o.salon_id
     WHERE o.request_id = ? AND o.offer_type != 'reject'
     ORDER BY o.offered_price ASC`
  );

  const getBroadcastCount = db.prepare('SELECT COUNT(*) AS cnt FROM request_broadcasts WHERE request_id = ?');

  const enriched = requests.map((r) => ({
    ...r,
    offers: getOffers.all(r.request_id),
    broadcasts_count: getBroadcastCount.get(r.request_id).cnt
  }));

  res.json({ requests: enriched });
});

// Cancel an open service request before booking
router.post('/requests/:requestId/cancel', authMiddleware, requireRole('customer'), (req, res) => {
  const customer = db.prepare('SELECT customer_id FROM customers WHERE user_id = ?').get(req.user.user_id);
  const requestId = Number(req.params.requestId);
  const sr = db
    .prepare('SELECT * FROM service_requests WHERE request_id = ? AND customer_id = ?')
    .get(requestId, customer.customer_id);

  if (!sr) return res.status(404).json({ error: 'Service request not found.' });
  if (sr.status !== 'open') return res.status(400).json({ error: 'Only open requests can be cancelled here.' });

  db.prepare("UPDATE service_requests SET status = 'cancelled' WHERE request_id = ?").run(requestId);
  db.prepare("UPDATE offers SET status = 'closed' WHERE request_id = ? AND status = 'pending'").run(requestId);
  logAudit(req.user.user_id, 'REQUEST_CANCELLED', 'service_request', requestId, 'Cancelled before booking');

  res.json({ success: true });
});

// Salon's incoming broadcasted requests
router.get('/requests/salon-feed', authMiddleware, requireRole('salon'), (req, res) => {
  const salon = db.prepare('SELECT salon_id FROM salons WHERE user_id = ?').get(req.user.user_id);
  const wallet = db.prepare('SELECT balance FROM wallets WHERE salon_id = ?').get(salon.salon_id);

  const feed = db
    .prepare(
      `SELECT sr.*, rb.distance_km, rb.sent_at,
              s.service_name, s.category,
              c.customer_id, cu.full_name AS customer_name, cu.user_id AS customer_user_id,
              (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.reviewed_user_id = cu.user_id) AS customer_rating,
              o.offer_id, o.offer_type, o.offered_price, o.message AS offer_message, o.status AS offer_status
       FROM request_broadcasts rb
       JOIN service_requests sr ON rb.request_id = sr.request_id
       JOIN services s ON sr.service_id = s.service_id
       JOIN customers c ON sr.customer_id = c.customer_id
       JOIN users cu ON c.user_id = cu.user_id
       LEFT JOIN offers o ON o.request_id = sr.request_id AND o.salon_id = rb.salon_id
       WHERE rb.salon_id = ?
       ORDER BY sr.request_id DESC`
    )
    .all(salon.salon_id);

  res.json({
    requests: feed,
    wallet_balance: wallet ? wallet.balance : 0,
    min_required_balance: MIN_SALON_WALLET_PKR
  });
});

// FR-06, FR-13, US-03: Salon accepts, rejects, or submits a counter-offer
router.post('/requests/:requestId/respond', authMiddleware, requireRole('salon'), (req, res) => {
  try {
    const requestId = Number(req.params.requestId);
    const { offer_type, offered_price, message = '' } = req.body;

    if (!['accept', 'reject', 'counter'].includes(offer_type)) {
      return res.status(400).json({ error: 'Invalid response type. Choose accept, reject, or counter.' });
    }

    const salon = db.prepare('SELECT * FROM salons WHERE user_id = ?').get(req.user.user_id);
    if (!salon || salon.approval_status !== 'approved') {
      return res.status(403).json({ error: 'Your salon must be approved to respond to requests.' });
    }

    const sr = db
      .prepare(
        `SELECT sr.*, s.service_name, c.user_id AS customer_user_id
         FROM service_requests sr
         JOIN services s ON sr.service_id = s.service_id
         JOIN customers c ON sr.customer_id = c.customer_id
         WHERE sr.request_id = ?`
      )
      .get(requestId);

    if (!sr) return res.status(404).json({ error: 'Service request not found.' });
    if (sr.status !== 'open') {
      return res.status(400).json({ error: 'This request is no longer open.' });
    }

    // FR-13 / US-03: Wallet balance check >= PKR 400 before accepting or submitting counter-offer
    const wallet = db.prepare('SELECT * FROM wallets WHERE salon_id = ?').get(salon.salon_id);
    if (offer_type !== 'reject' && (!wallet || wallet.balance < MIN_SALON_WALLET_PKR)) {
      return res.status(400).json({
        error: `Minimum wallet balance of PKR ${MIN_SALON_WALLET_PKR} is required to accept requests or submit offers. Current balance: PKR ${wallet ? wallet.balance : 0}.`
      });
    }

    const finalOfferPrice =
      offer_type === 'accept'
        ? sr.proposed_budget
        : offer_type === 'counter'
        ? Number(offered_price)
        : sr.proposed_budget;

    if (offer_type === 'counter' && (!finalOfferPrice || finalOfferPrice <= 0)) {
      return res.status(400).json({ error: 'Enter a valid counter-offer amount in PKR.' });
    }

    const offerStatus = offer_type === 'reject' ? 'rejected' : 'pending';

    const existingOffer = db
      .prepare('SELECT offer_id FROM offers WHERE request_id = ? AND salon_id = ?')
      .get(requestId, salon.salon_id);

    let offerId;
    if (existingOffer) {
      db.prepare(
        'UPDATE offers SET offer_type = ?, offered_price = ?, message = ?, status = ? WHERE offer_id = ?'
      ).run(offer_type, finalOfferPrice, message.trim(), offerStatus, existingOffer.offer_id);
      offerId = existingOffer.offer_id;
    } else {
      const ins = db
        .prepare(
          'INSERT INTO offers (request_id, salon_id, offer_type, offered_price, message, status) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(requestId, salon.salon_id, offer_type, finalOfferPrice, message.trim(), offerStatus);
      offerId = Number(ins.lastInsertRowid);
    }

    const io = req.app.get('io');
    if (offer_type !== 'reject') {
      const label = offer_type === 'accept' ? 'accepted your budget' : `sent a counter-offer of PKR ${finalOfferPrice}`;
      createNotification(io, sr.customer_user_id, {
        type: 'offer_received',
        title: offer_type === 'accept' ? 'Salon Accepted Your Request' : 'New Counter-Offer Received',
        message: `${salon.salon_name} ${label} for ${sr.service_name}.`
      });
      if (io) {
        io.to(`user:${sr.customer_user_id}`).emit('offer:new', { request_id: requestId, offer_id: offerId });
      }
    }

    logAudit(
      req.user.user_id,
      `OFFER_${offer_type.toUpperCase()}`,
      'offer',
      offerId,
      `Request #${requestId}, Price PKR ${finalOfferPrice}`
    );

    const offer = db.prepare('SELECT * FROM offers WHERE offer_id = ?').get(offerId);
    res.json({ offer });
  } catch (err) {
    console.error('Respond request error:', err);
    res.status(500).json({ error: 'Could not submit response.' });
  }
});

module.exports = router;
