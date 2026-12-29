const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'queease.sqlite');
const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer', 'salon', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
      address TEXT DEFAULT '',
      latitude REAL NOT NULL DEFAULT 31.5204,
      longitude REAL NOT NULL DEFAULT 74.3587
    );

    CREATE TABLE IF NOT EXISTS salons (
      salon_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
      salon_name TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending', 'approved', 'rejected'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      admin_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS services (
      service_id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      default_price REAL NOT NULL DEFAULT 500
    );

    CREATE TABLE IF NOT EXISTS salon_services (
      salon_service_id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL REFERENCES salons(salon_id) ON DELETE CASCADE,
      service_id INTEGER NOT NULL REFERENCES services(service_id) ON DELETE CASCADE,
      salon_price REAL NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      is_available INTEGER NOT NULL DEFAULT 1,
      UNIQUE(salon_id, service_id)
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      request_id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
      service_id INTEGER NOT NULL REFERENCES services(service_id),
      proposed_budget REAL NOT NULL,
      notes TEXT DEFAULT '',
      address TEXT DEFAULT '',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'accepted', 'cancelled', 'completed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS request_broadcasts (
      broadcast_id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES service_requests(request_id) ON DELETE CASCADE,
      salon_id INTEGER NOT NULL REFERENCES salons(salon_id) ON DELETE CASCADE,
      distance_km REAL NOT NULL DEFAULT 0,
      delivery_status TEXT NOT NULL DEFAULT 'sent',
      sent_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(request_id, salon_id)
    );

    CREATE TABLE IF NOT EXISTS offers (
      offer_id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES service_requests(request_id) ON DELETE CASCADE,
      salon_id INTEGER NOT NULL REFERENCES salons(salon_id) ON DELETE CASCADE,
      offer_type TEXT NOT NULL CHECK(offer_type IN ('accept', 'reject', 'counter')),
      offered_price REAL NOT NULL,
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'rejected', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(request_id, salon_id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      booking_id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL UNIQUE REFERENCES service_requests(request_id) ON DELETE CASCADE,
      offer_id INTEGER NOT NULL UNIQUE REFERENCES offers(offer_id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(customer_id),
      salon_id INTEGER NOT NULL REFERENCES salons(salon_id),
      final_price REAL NOT NULL,
      scheduled_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'arrived', 'in_service', 'awaiting_completion', 'completed', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS service_sessions (
      session_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(booking_id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'active', 'completed', 'cancelled')),
      started_at TEXT,
      ended_at TEXT,
      customer_completed INTEGER NOT NULL DEFAULT 0,
      salon_completed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS location_tracking (
      tracking_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(booking_id) ON DELETE CASCADE,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      distance_meters REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cancellations (
      cancellation_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(booking_id) ON DELETE CASCADE,
      cancelled_by_user_id INTEGER NOT NULL REFERENCES users(user_id),
      reason TEXT NOT NULL,
      cancelled_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallets (
      wallet_id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL UNIQUE REFERENCES salons(salon_id) ON DELETE CASCADE,
      balance REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      transaction_id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id INTEGER NOT NULL REFERENCES wallets(wallet_id) ON DELETE CASCADE,
      booking_id INTEGER REFERENCES bookings(booking_id),
      type TEXT NOT NULL CHECK(type IN ('topup', 'commission_deduction', 'adjustment')),
      payment_method TEXT DEFAULT 'System',
      reference_no TEXT DEFAULT '',
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS commissions (
      commission_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(booking_id) ON DELETE CASCADE,
      transaction_id INTEGER REFERENCES wallet_transactions(transaction_id),
      rate REAL NOT NULL DEFAULT 0.08,
      commission_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'deducted' CHECK(status IN ('deducted', 'pending_insufficient_balance')),
      deducted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      review_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(booking_id) ON DELETE CASCADE,
      reviewer_user_id INTEGER NOT NULL REFERENCES users(user_id),
      reviewed_user_id INTEGER NOT NULL REFERENCES users(user_id),
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(booking_id, reviewer_user_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      booking_id INTEGER REFERENCES bookings(booking_id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaints (
      complaint_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER REFERENCES bookings(booking_id),
      submitted_by_user_id INTEGER NOT NULL REFERENCES users(user_id),
      assigned_admin_id INTEGER REFERENCES admins(admin_id),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_review', 'resolved')),
      resolution TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      message_id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(booking_id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(user_id),
      sender_role TEXT NOT NULL CHECK(sender_role IN ('customer', 'salon')),
      message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'location', 'contact')),
      content TEXT NOT NULL DEFAULT '',
      latitude REAL,
      longitude REAL,
      location_label TEXT DEFAULT '',
      contact_number TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      log_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(user_id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function seedDatabase() {
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (existingUsers.cnt > 0) return;

  const services = [
    ['Classic Haircut', 'Haircut', 'Precision haircut tailored to your style and hair texture.', 500],
    ['Beard Trim & Styling', 'Beard', 'Clean beard shaping, razor lining, and conditioning.', 350],
    ['Haircut & Beard Combo', 'Combo', 'Complete haircut paired with detailed beard sculpting.', 800],
    ['Executive Grooming Package', 'Grooming', 'Haircut, beard trim, facial cleanse, and head massage.', 1400],
    ['Hair Styling & Wash', 'Styling', 'Shampoo wash, blow-dry, and event-ready styling.', 600],
    ['Facial & Skin Cleanse', 'Skincare', 'Deep pore cleansing facial for fresh skin.', 1100]
  ];

  const insertService = db.prepare(
    'INSERT INTO services (service_name, category, description, default_price) VALUES (?, ?, ?, ?)'
  );
  for (const s of services) {
    insertService.run(...s);
  }

  const hash = bcrypt.hashSync('Password123!', 10);

  // Admin
  const adminUser = db.prepare(
    "INSERT INTO users (full_name, email, password_hash, phone, role, status) VALUES (?, ?, ?, ?, 'admin', 'active')"
  ).run('Platform Administrator', 'admin@queease.pk', hash, '+92 300 0000001');
  db.prepare('INSERT INTO admins (user_id) VALUES (?)').run(adminUser.lastInsertRowid);

  // Customer (Subhan Altaf)
  const custUser = db.prepare(
    "INSERT INTO users (full_name, email, password_hash, phone, role, status) VALUES (?, ?, ?, ?, 'customer', 'active')"
  ).run('Subhan Altaf', 'customer@queease.pk', hash, '+92 301 4567890');
  db.prepare(
    'INSERT INTO customers (user_id, address, latitude, longitude) VALUES (?, ?, ?, ?)'
  ).run(custUser.lastInsertRowid, 'Gulberg III, Main Boulevard, Lahore', 31.5105, 74.3487);

  // Salons around Lahore
  const salonsData = [
    {
      owner: 'Zarkhan Stylist',
      email: 'salon@queease.pk',
      phone: '+92 321 9876543',
      salon_name: 'Royal Edge Grooming Lounge',
      address: 'MM Alam Road, Block C2 Gulberg III, Lahore',
      lat: 31.5122,
      lng: 74.3514,
      wallet: 1500
    },
    {
      owner: 'Hamza Sheikh',
      email: 'crown@queease.pk',
      phone: '+92 333 1122334',
      salon_name: 'Crown & Blade Studio',
      address: 'Liberty Market, Gulberg II, Lahore',
      lat: 31.5112,
      lng: 74.3428,
      wallet: 950
    },
    {
      owner: 'Bilal Ahmed',
      email: 'heritage@queease.pk',
      phone: '+92 345 5566778',
      salon_name: 'Heritage Barber House',
      address: 'Model Town Link Road, Lahore',
      lat: 31.4839,
      lng: 74.3256,
      wallet: 250 // Below PKR 400 to demonstrate wallet threshold enforcement
    }
  ];

  const allServices = db.prepare('SELECT service_id, default_price FROM services').all();
  const insertSalonUser = db.prepare(
    "INSERT INTO users (full_name, email, password_hash, phone, role, status) VALUES (?, ?, ?, ?, 'salon', 'active')"
  );
  const insertSalon = db.prepare(
    "INSERT INTO salons (user_id, salon_name, address, latitude, longitude, approval_status) VALUES (?, ?, ?, ?, ?, 'approved')"
  );
  const insertWallet = db.prepare('INSERT INTO wallets (salon_id, balance) VALUES (?, ?)');
  const insertTx = db.prepare(
    "INSERT INTO wallet_transactions (wallet_id, type, payment_method, reference_no, amount, balance_after) VALUES (?, 'topup', 'JazzCash', ?, ?, ?)"
  );
  const insertSalonService = db.prepare(
    'INSERT INTO salon_services (salon_id, service_id, salon_price, duration_minutes, is_available) VALUES (?, ?, ?, ?, 1)'
  );

  salonsData.forEach((s, idx) => {
    const u = insertSalonUser.run(s.owner, s.email, hash, s.phone);
    const sal = insertSalon.run(u.lastInsertRowid, s.salon_name, s.address, s.lat, s.lng);
    const salonId = sal.lastInsertRowid;
    const w = insertWallet.run(salonId, s.wallet);
    insertTx.run(w.lastInsertRowid, `SEED-JC-${1000 + idx}`, s.wallet, s.wallet);
    for (const svc of allServices) {
      const priceFactor = idx === 0 ? 1 : idx === 1 ? 1.1 : 0.9;
      insertSalonService.run(salonId, svc.service_id, Math.round(svc.default_price * priceFactor), 30);
    }
  });
}

initSchema();
seedDatabase();

module.exports = db;
