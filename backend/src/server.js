require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const db = require('./db');
const { JWT_SECRET } = require('./utils');

const authRoutes = require('./routes/auth');
const requestRoutes = require('./routes/requests');
const bookingRoutes = require('./routes/bookings');
const walletRoutes = require('./routes/wallet');
const notificationRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
  }
});

app.set('io', io);
app.use(cors());
app.use(express.json());

// Socket.IO authentication & room subscription
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.user = decoded;
  } catch {
    // Allow connection without user room if token invalid
  }
  next();
});

io.on('connection', (socket) => {
  if (socket.user && socket.user.user_id) {
    socket.join(`user:${socket.user.user_id}`);
  }

  socket.on('booking:join', (bookingId) => {
    if (bookingId) socket.join(`booking:${bookingId}`);
  });

  socket.on('booking:leave', (bookingId) => {
    if (bookingId) socket.leave(`booking:${bookingId}`);
  });
});

app.get('/api/health', (req, res) => {
  const counts = db.prepare('SELECT COUNT(*) AS users FROM users').get();
  res.json({ status: 'ok', service: 'QueEase API', users: counts.users });
});

app.use('/api/auth', authRoutes);
app.use('/api', requestRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api', notificationRoutes);
app.use('/api/admin', adminRoutes);

const frontendDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`QueEase backend server listening on http://localhost:${PORT}`);
});
