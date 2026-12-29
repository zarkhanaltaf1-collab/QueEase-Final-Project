const express = require('express');
const db = require('../db');
const {
  authMiddleware,
  requireRole,
  haversineKm,
  createNotification,
  logAudit,
  COMMISSION_RATE,
  ARRIVAL_THRESHOLD_METERS
} = require('../utils');

const router = express.Router();

function getBookingFull(bookingId) {
  const booking = db
    .prepare(
      `SELECT b.*,
              sr.proposed_budget, sr.notes AS request_notes, sr.address AS customer_address,
              sr.latitude AS customer_request_lat, sr.longitude AS customer_request_lng,
              svc.service_name, svc.category,
              c.user_id AS customer_user_id, cu.full_name AS customer_name, cu.phone AS customer_phone,
              sal.user_id AS salon_user_id, sal.salon_name, sal.address AS salon_address,
              sal.latitude AS salon_lat, sal.longitude AS salon_lng,
              su.full_name AS salon_owner_name, su.phone AS salon_phone,
              ss.session_id, ss.status AS session_status, ss.started_at, ss.ended_at,
              ss.customer_completed, ss.salon_completed,
              can.reason AS cancellation_reason, can.cancelled_at, can.cancelled_by_user_id,
              com.commission_amount, com.status AS commission_status
       FROM bookings b
       JOIN service_requests sr ON b.request_id = sr.request_id
       JOIN services svc ON sr.service_id = svc.service_id
       JOIN customers c ON b.customer_id = c.customer_id
       JOIN users cu ON c.user_id = cu.user_id
       JOIN salons sal ON b.salon_id = sal.salon_id
       JOIN users su ON sal.user_id = su.user_id
       LEFT JOIN service_sessions ss ON b.booking_id = ss.booking_id
       LEFT JOIN cancellations can ON b.booking_id = can.booking_id
       LEFT JOIN commissions com ON b.booking_id = com.booking_id
       WHERE b.booking_id = ?`
    )
    .get(bookingId);

  if (!booking) return null;

  const latestLocation = db
    .prepare('SELECT * FROM location_tracking WHERE booking_id = ? ORDER BY tracking_id DESC LIMIT 1')
    .get(bookingId);

  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name AS reviewer_name, u.role AS reviewer_role
       FROM reviews r
       JOIN users u ON r.reviewer_user_id = u.user_id
       WHERE r.booking_id = ?`
    )
    .all(bookingId);

  const chatCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM chat_messages WHERE booking_id = ?')
    .get(bookingId).cnt;

  return {
    ...booking,
    latest_location: latestLocation || null,
    reviews,
    chat_unlocked: true,
    chat_count: chatCount
  };
}

function assertBookingParticipant(booking, userId) {
  return booking.customer_user_id === userId || booking.salon_user_id === userId;
}

// FR-07, US-02: Customer confirms a salon offer -> creates booking & unlocks chat + tracking
router.post('/', authMiddleware, requireRole('customer'), (req, res) => {
  try {
    const { offer_id } = req.body;
    if (!offer_id) return res.status(400).json({ error: 'Offer ID is required.' });

    const customer = db.prepare('SELECT * FROM customers WHERE user_id = ?').get(req.user.user_id);
    const offer = db
      .prepare(
        `SELECT o.*, sr.customer_id, sr.service_id, sr.status AS request_status,
                sal.salon_name, sal.user_id AS salon_user_id, svc.service_name
         FROM offers o
         JOIN service_requests sr ON o.request_id = sr.request_id
         JOIN salons sal ON o.salon_id = sal.salon_id
         JOIN services svc ON sr.service_id = svc.service_id
         WHERE o.offer_id = ?`
      )
      .get(Number(offer_id));

    if (!offer) return res.status(404).json({ error: 'Offer not found.' });
    if (offer.customer_id !== customer.customer_id) {
      return res.status(403).json({ error: 'You cannot confirm an offer for another user.' });
    }
    if (offer.request_status !== 'open' || offer.status !== 'pending') {
      return res.status(400).json({ error: 'This offer is no longer available.' });
    }

    const bookingRes = db
      .prepare(
        `INSERT INTO bookings (request_id, offer_id, customer_id, salon_id, final_price, status)
         VALUES (?, ?, ?, ?, ?, 'confirmed')`
      )
      .run(offer.request_id, offer.offer_id, customer.customer_id, offer.salon_id, offer.offered_price);

    const bookingId = Number(bookingRes.lastInsertRowid);

    db.prepare("UPDATE offers SET status = 'accepted' WHERE offer_id = ?").run(offer.offer_id);
    db.prepare("UPDATE offers SET status = 'closed' WHERE request_id = ? AND offer_id != ? AND status = 'pending'").run(
      offer.request_id,
      offer.offer_id
    );
    db.prepare("UPDATE service_requests SET status = 'accepted' WHERE request_id = ?").run(offer.request_id);
    db.prepare("INSERT INTO service_sessions (booking_id, status) VALUES (?, 'waiting')").run(bookingId);

    // Seed initial location tracking point from customer's coordinates
    db.prepare(
      'INSERT INTO location_tracking (booking_id, latitude, longitude, distance_meters, is_active) VALUES (?, ?, ?, ?, 1)'
    ).run(bookingId, customer.latitude, customer.longitude, null);

    // Seed a welcome system-context message or keep chat ready
    const io = req.app.get('io');
    createNotification(io, offer.salon_user_id, {
      bookingId,
      type: 'booking_confirmed',
      title: 'Booking Confirmed!',
      message: `${req.user.full_name} confirmed your offer of PKR ${offer.offered_price} for ${offer.service_name}. Chat & location sharing are now open.`
    });

    createNotification(io, req.user.user_id, {
      bookingId,
      type: 'booking_confirmed',
      title: 'Appointment Confirmed',
      message: `Your booking with ${offer.salon_name} for PKR ${offer.offered_price} is confirmed. You can now chat and navigate.`
    });

    if (io) {
      io.to(`user:${offer.salon_user_id}`).emit('booking:updated', { booking_id: bookingId, status: 'confirmed' });
    }

    logAudit(req.user.user_id, 'BOOKING_CONFIRMED', 'booking', bookingId, `Offer #${offer.offer_id}, PKR ${offer.offered_price}`);

    res.status(201).json({ booking: getBookingFull(bookingId) });
  } catch (err) {
    console.error('Confirm booking error:', err);
    res.status(500).json({ error: 'Could not confirm booking.' });
  }
});

// FR-17: Booking list & history
router.get('/', authMiddleware, (req, res) => {
  let rows = [];
  if (req.user.role === 'customer') {
    const customer = db.prepare('SELECT customer_id FROM customers WHERE user_id = ?').get(req.user.user_id);
    rows = db
      .prepare('SELECT booking_id FROM bookings WHERE customer_id = ? ORDER BY booking_id DESC')
      .all(customer.customer_id);
  } else if (req.user.role === 'salon') {
    const salon = db.prepare('SELECT salon_id FROM salons WHERE user_id = ?').get(req.user.user_id);
    rows = db
      .prepare('SELECT booking_id FROM bookings WHERE salon_id = ? ORDER BY booking_id DESC')
      .all(salon.salon_id);
  } else {
    rows = db.prepare('SELECT booking_id FROM bookings ORDER BY booking_id DESC').all();
  }

  const bookings = rows.map((r) => getBookingFull(r.booking_id));
  res.json({ bookings });
});

router.get('/:bookingId', authMiddleware, (req, res) => {
  const booking = getBookingFull(Number(req.params.bookingId));
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  if (req.user.role !== 'admin' && !assertBookingParticipant(booking, req.user.user_id)) {
    return res.status(403).json({ error: 'Unauthorized to view this booking.' });
  }
  res.json({ booking });
});

// FR-09, FR-10, US-04, NFR-11: Live customer location tracking & automatic service start on arrival
router.post('/:bookingId/location', authMiddleware, requireRole('customer'), (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    const booking = getBookingFull(bookingId);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (booking.customer_user_id !== req.user.user_id) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (!['confirmed', 'arrived'].includes(booking.status)) {
      return res.status(400).json({ error: 'Location tracking is only active while travelling to a confirmed booking.' });
    }

    const { latitude, longitude, arrive = false } = req.body;
    const lat = arrive ? booking.salon_lat : Number(latitude);
    const lng = arrive ? booking.salon_lng : Number(longitude);

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    }

    const distKm = haversineKm(lat, lng, booking.salon_lat, booking.salon_lng);
    const distanceMeters = Math.round(distKm * 1000);
    const hasArrived = Boolean(arrive) || distanceMeters <= ARRIVAL_THRESHOLD_METERS;

    // Update customer's current coordinates as well
    db.prepare('UPDATE customers SET latitude = ?, longitude = ? WHERE customer_id = ?').run(
      lat,
      lng,
      booking.customer_id
    );

    db.prepare(
      'INSERT INTO location_tracking (booking_id, latitude, longitude, distance_meters, is_active) VALUES (?, ?, ?, ?, ?)'
    ).run(bookingId, lat, lng, distanceMeters, hasArrived ? 0 : 1);

    const io = req.app.get('io');

    if (hasArrived) {
      // FR-09: stop location sharing when customer arrives; FR-10: automatically start service session
      db.prepare("UPDATE location_tracking SET is_active = 0 WHERE booking_id = ?").run(bookingId);
      db.prepare("UPDATE bookings SET status = 'in_service' WHERE booking_id = ?").run(bookingId);
      db.prepare(
        "UPDATE service_sessions SET status = 'active', started_at = datetime('now') WHERE booking_id = ?"
      ).run(bookingId);

      createNotification(io, booking.salon_user_id, {
        bookingId,
        type: 'customer_arrival',
        title: 'Customer Arrived — Service Started',
        message: `${booking.customer_name} has arrived at ${booking.salon_name}. Location sharing stopped and service session is now active.`
      });
      createNotification(io, booking.customer_user_id, {
        bookingId,
        type: 'service_started',
        title: 'Arrived — Service Session Active',
        message: `You have arrived at ${booking.salon_name}. Location sharing has stopped and your service has started automatically.`
      });

      if (io) {
        io.to(`booking:${bookingId}`).emit('location:updated', {
          booking_id: bookingId,
          latitude: lat,
          longitude: lng,
          distance_meters: distanceMeters,
          arrived: true
        });
        io.to(`user:${booking.salon_user_id}`).emit('booking:updated', { booking_id: bookingId, status: 'in_service' });
        io.to(`user:${booking.customer_user_id}`).emit('booking:updated', { booking_id: bookingId, status: 'in_service' });
      }

      logAudit(req.user.user_id, 'CUSTOMER_ARRIVED_AUTO_START', 'booking', bookingId, `Distance ${distanceMeters}m`);
    } else {
      if (io) {
        io.to(`booking:${bookingId}`).emit('location:updated', {
          booking_id: bookingId,
          latitude: lat,
          longitude: lng,
          distance_meters: distanceMeters,
          arrived: false
        });
        io.to(`user:${booking.salon_user_id}`).emit('location:updated', {
          booking_id: bookingId,
          latitude: lat,
          longitude: lng,
          distance_meters: distanceMeters,
          arrived: false
        });
      }
    }

    res.json({
      booking: getBookingFull(bookingId),
      distance_meters: distanceMeters,
      arrived: hasArrived
    });
  } catch (err) {
    console.error('Location update error:', err);
    res.status(500).json({ error: 'Could not update location.' });
  }
});

// FR-12, FR-14, US-05: Service completion & automatic 8% commission deduction
router.post('/:bookingId/complete', authMiddleware, (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    const booking = getBookingFull(bookingId);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!assertBookingParticipant(booking, req.user.user_id)) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (!['confirmed', 'arrived', 'in_service', 'awaiting_completion'].includes(booking.status)) {
      return res.status(400).json({ error: `Cannot complete a booking in status '${booking.status}'.` });
    }

    const isCustomer = req.user.user_id === booking.customer_user_id;
    const isSalon = req.user.user_id === booking.salon_user_id;

    // Ensure session is active if salon/customer completes directly
    db.prepare(
      "UPDATE service_sessions SET started_at = COALESCE(started_at, datetime('now')) WHERE booking_id = ?"
    ).run(bookingId);

    if (isCustomer) {
      db.prepare('UPDATE service_sessions SET customer_completed = 1 WHERE booking_id = ?').run(bookingId);
    }
    if (isSalon) {
      db.prepare('UPDATE service_sessions SET salon_completed = 1 WHERE booking_id = ?').run(bookingId);
    }

    const session = db.prepare('SELECT * FROM service_sessions WHERE booking_id = ?').get(bookingId);
    const bothConfirmed = session.customer_completed === 1 && session.salon_completed === 1;
    const io = req.app.get('io');

    if (bothConfirmed) {
      // Finalize completion & deduct 8% commission
      db.prepare("UPDATE location_tracking SET is_active = 0 WHERE booking_id = ?").run(bookingId);
      db.prepare("UPDATE bookings SET status = 'completed' WHERE booking_id = ?").run(bookingId);
      db.prepare("UPDATE service_requests SET status = 'completed' WHERE request_id = ?").run(booking.request_id);
      db.prepare("UPDATE service_sessions SET status = 'completed', ended_at = datetime('now') WHERE booking_id = ?").run(
        bookingId
      );

      const commissionAmount = Number((booking.final_price * COMMISSION_RATE).toFixed(2));
      const wallet = db.prepare('SELECT * FROM wallets WHERE salon_id = ?').get(booking.salon_id);

      let txId = null;
      let commissionStatus = 'deducted';

      if (wallet && wallet.balance >= commissionAmount) {
        const newBalance = Number((wallet.balance - commissionAmount).toFixed(2));
        db.prepare("UPDATE wallets SET balance = ?, updated_at = datetime('now') WHERE wallet_id = ?").run(
          newBalance,
          wallet.wallet_id
        );
        const tx = db
          .prepare(
            `INSERT INTO wallet_transactions (wallet_id, booking_id, type, payment_method, reference_no, amount, balance_after)
             VALUES (?, ?, 'commission_deduction', 'System', ?, ?, ?)`
          )
          .run(wallet.wallet_id, bookingId, `COMM-BK-${bookingId}`, -commissionAmount, newBalance);
        txId = Number(tx.lastInsertRowid);
      } else {
        commissionStatus = 'pending_insufficient_balance';
        // US-05 Exception Handling: record an administrative alert in complaints/audit
        db.prepare(
          `INSERT INTO complaints (booking_id, submitted_by_user_id, subject, description, status)
           VALUES (?, ?, ?, ?, 'open')`
        ).run(
          bookingId,
          booking.salon_user_id,
          `Insufficient Wallet Balance for Commission (Booking #${bookingId})`,
          `Automatic 8% commission of PKR ${commissionAmount} could not be deducted because salon wallet balance is PKR ${wallet ? wallet.balance : 0}.`
        );
      }

      db.prepare(
        'INSERT INTO commissions (booking_id, transaction_id, rate, commission_amount, status) VALUES (?, ?, ?, ?, ?)'
      ).run(bookingId, txId, COMMISSION_RATE, commissionAmount, commissionStatus);

      createNotification(io, booking.customer_user_id, {
        bookingId,
        type: 'service_completed',
        title: 'Service Completed',
        message: `Your grooming session with ${booking.salon_name} is complete. Please leave a rating & review.`
      });
      createNotification(io, booking.salon_user_id, {
        bookingId,
        type: 'service_completed',
        title: 'Service Completed & Commission Processed',
        message: `Booking #${bookingId} completed. 8% platform fee (PKR ${commissionAmount}) has been ${commissionStatus === 'deducted' ? 'deducted from your wallet' : 'flagged for wallet top-up'}.`
      });

      if (io) {
        io.to(`user:${booking.customer_user_id}`).emit('booking:updated', { booking_id: bookingId, status: 'completed' });
        io.to(`user:${booking.salon_user_id}`).emit('booking:updated', { booking_id: bookingId, status: 'completed' });
      }

      logAudit(req.user.user_id, 'SERVICE_COMPLETED', 'booking', bookingId, `Commission PKR ${commissionAmount} (${commissionStatus})`);
    } else {
      db.prepare("UPDATE bookings SET status = 'awaiting_completion' WHERE booking_id = ?").run(bookingId);
      const otherUserId = isCustomer ? booking.salon_user_id : booking.customer_user_id;
      const actorLabel = isCustomer ? booking.customer_name : booking.salon_name;

      createNotification(io, otherUserId, {
        bookingId,
        type: 'completion_pending',
        title: 'Confirm Service Completion',
        message: `${actorLabel} marked Booking #${bookingId} as completed. Please confirm completion to finalize.`
      });

      if (io) {
        io.to(`user:${otherUserId}`).emit('booking:updated', { booking_id: bookingId, status: 'awaiting_completion' });
      }
      logAudit(req.user.user_id, 'COMPLETION_MARKED', 'booking', bookingId, `Marked by ${req.user.role}`);
    }

    res.json({ booking: getBookingFull(bookingId) });
  } catch (err) {
    console.error('Complete booking error:', err);
    res.status(500).json({ error: 'Could not process completion.' });
  }
});

// FR-11, US-06: Cancel booking with mandatory valid reason
router.post('/:bookingId/cancel', authMiddleware, (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    const { reason } = req.body;
    if (!reason || reason.trim().length < 3) {
      return res.status(400).json({ error: 'A valid cancellation reason (at least 3 characters) is required.' });
    }

    const booking = getBookingFull(bookingId);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!assertBookingParticipant(booking, req.user.user_id)) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (['completed', 'cancelled'].includes(booking.status)) {
      return res.status(400).json({ error: `Cannot cancel a booking that is already ${booking.status}.` });
    }

    db.prepare("UPDATE location_tracking SET is_active = 0 WHERE booking_id = ?").run(bookingId);
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE booking_id = ?").run(bookingId);
    db.prepare("UPDATE service_requests SET status = 'cancelled' WHERE request_id = ?").run(booking.request_id);
    db.prepare("UPDATE service_sessions SET status = 'cancelled', ended_at = datetime('now') WHERE booking_id = ?").run(
      bookingId
    );
    db.prepare(
      'INSERT INTO cancellations (booking_id, cancelled_by_user_id, reason) VALUES (?, ?, ?)'
    ).run(bookingId, req.user.user_id, reason.trim());

    const otherUserId =
      req.user.user_id === booking.customer_user_id ? booking.salon_user_id : booking.customer_user_id;
    const io = req.app.get('io');

    createNotification(io, otherUserId, {
      bookingId,
      type: 'booking_cancelled',
      title: 'Booking Cancelled',
      message: `${req.user.full_name} cancelled Booking #${bookingId}. Reason: "${reason.trim()}"`
    });
    if (io) {
      io.to(`user:${otherUserId}`).emit('booking:updated', { booking_id: bookingId, status: 'cancelled' });
    }

    logAudit(req.user.user_id, 'BOOKING_CANCELLED', 'booking', bookingId, reason.trim());
    res.json({ booking: getBookingFull(bookingId) });
  } catch (err) {
    console.error('Cancel booking error:', err);
    res.status(500).json({ error: 'Could not cancel booking.' });
  }
});

// FR-15: Ratings & Reviews (customer <-> salon)
router.post('/:bookingId/review', authMiddleware, (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    const { rating, comment = '' } = req.body;
    const numericRating = Number(rating);

    if (!numericRating || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }

    const booking = getBookingFull(bookingId);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!assertBookingParticipant(booking, req.user.user_id)) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (booking.status !== 'completed') {
      return res.status(400).json({ error: 'Reviews can only be submitted after service completion.' });
    }

    const reviewedUserId =
      req.user.user_id === booking.customer_user_id ? booking.salon_user_id : booking.customer_user_id;

    const existing = db
      .prepare('SELECT review_id FROM reviews WHERE booking_id = ? AND reviewer_user_id = ?')
      .get(bookingId, req.user.user_id);
    if (existing) {
      return res.status(409).json({ error: 'You have already submitted a review for this booking.' });
    }

    db.prepare(
      'INSERT INTO reviews (booking_id, reviewer_user_id, reviewed_user_id, rating, comment) VALUES (?, ?, ?, ?, ?)'
    ).run(bookingId, req.user.user_id, reviewedUserId, numericRating, comment.trim());

    logAudit(req.user.user_id, 'REVIEW_SUBMITTED', 'booking', bookingId, `Rating ${numericRating}/5`);
    res.status(201).json({ booking: getBookingFull(bookingId) });
  } catch (err) {
    console.error('Review error:', err);
    res.status(500).json({ error: 'Could not save review.' });
  }
});

// ============================================================================
// NEW FEATURE: Post-Acceptance User & Salon Chat (Text, Location, Contact Number)
// ============================================================================

router.get('/:bookingId/chat', authMiddleware, (req, res) => {
  const bookingId = Number(req.params.bookingId);
  const booking = getBookingFull(bookingId);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  if (!assertBookingParticipant(booking, req.user.user_id)) {
    return res.status(403).json({ error: 'Chat is restricted to the confirmed customer and salon.' });
  }

  const messages = db
    .prepare(
      `SELECT cm.*, u.full_name AS sender_name
       FROM chat_messages cm
       JOIN users u ON cm.sender_user_id = u.user_id
       WHERE cm.booking_id = ?
       ORDER BY cm.message_id ASC`
    )
    .all(bookingId);

  res.json({
    messages,
    can_send: !['cancelled', 'completed'].includes(booking.status),
    booking_status: booking.status
  });
});

router.post('/:bookingId/chat', authMiddleware, (req, res) => {
  try {
    const bookingId = Number(req.params.bookingId);
    const booking = getBookingFull(bookingId);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!assertBookingParticipant(booking, req.user.user_id)) {
      return res.status(403).json({ error: 'Chat is only available to the accepted customer and salon.' });
    }
    if (['cancelled', 'completed'].includes(booking.status)) {
      return res.status(400).json({ error: `Chat is closed because booking is ${booking.status}.` });
    }

    const { message_type = 'text', content = '', latitude, longitude, location_label, contact_number } = req.body;
    if (!['text', 'location', 'contact'].includes(message_type)) {
      return res.status(400).json({ error: 'Invalid message type.' });
    }

    const senderRole = req.user.user_id === booking.customer_user_id ? 'customer' : 'salon';
    let finalContent = content.trim();
    let finalLat = null;
    let finalLng = null;
    let finalLabel = '';
    let finalContact = '';

    if (message_type === 'text') {
      if (!finalContent) return res.status(400).json({ error: 'Message cannot be empty.' });
    } else if (message_type === 'location') {
      if (latitude !== undefined && longitude !== undefined) {
        finalLat = Number(latitude);
        finalLng = Number(longitude);
      } else if (senderRole === 'salon') {
        finalLat = booking.salon_lat;
        finalLng = booking.salon_lng;
      } else {
        finalLat = booking.latest_location ? booking.latest_location.latitude : booking.customer_request_lat;
        finalLng = booking.latest_location ? booking.latest_location.longitude : booking.customer_request_lng;
      }
      finalLabel =
        (location_label && location_label.trim()) ||
        (senderRole === 'salon' ? booking.salon_address : booking.customer_address || 'Current Location');
      if (!finalContent) {
        finalContent = `Shared location: ${finalLabel}`;
      }
    } else if (message_type === 'contact') {
      finalContact = (contact_number && contact_number.trim()) || req.user.phone;
      if (!finalContact) return res.status(400).json({ error: 'Contact number is required.' });
      if (!finalContent) {
        finalContent = `Shared contact number: ${finalContact}`;
      }
    }

    const ins = db
      .prepare(
        `INSERT INTO chat_messages
         (booking_id, sender_user_id, sender_role, message_type, content, latitude, longitude, location_label, contact_number)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bookingId,
        req.user.user_id,
        senderRole,
        message_type,
        finalContent,
        finalLat,
        finalLng,
        finalLabel,
        finalContact
      );

    const saved = db
      .prepare(
        `SELECT cm.*, u.full_name AS sender_name
         FROM chat_messages cm
         JOIN users u ON cm.sender_user_id = u.user_id
         WHERE cm.message_id = ?`
      )
      .get(ins.lastInsertRowid);

    const otherUserId = senderRole === 'customer' ? booking.salon_user_id : booking.customer_user_id;
    const io = req.app.get('io');

    if (io) {
      io.to(`booking:${bookingId}`).emit('chat:message', saved);
      io.to(`user:${otherUserId}`).emit('chat:message', saved);
    }

    createNotification(io, otherUserId, {
      bookingId,
      type: 'chat_message',
      title: `New Message from ${senderRole === 'salon' ? booking.salon_name : booking.customer_name}`,
      message: finalContent
    });

    logAudit(req.user.user_id, 'CHAT_MESSAGE_SENT', 'booking', bookingId, `Type: ${message_type}`);
    res.status(201).json({ message: saved });
  } catch (err) {
    console.error('Chat send error:', err);
    res.status(500).json({ error: 'Could not send chat message.' });
  }
});

module.exports = router;
