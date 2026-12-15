import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import connectDB from './config/db.js';
import authRoutes from './routes/auth.js';
import {
  ENTERPRISE_DOMAINS,
  LEGACY_MODULE_ALIASES,
  getMountedModuleList
} from './modules/moduleRegistry.js';

dotenv.config();

// Connect to MongoDB
connectDB();

const app = express();
const server = http.createServer(app);

// Socket.IO Setup
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => callback(null, true),
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Middleware
app.use(cors({
  origin: (origin, callback) => callback(null, true),
  credentials: true
}));
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/auth', authRoutes);

// Register manufacturing modules dynamically from the central Enterprise Registry
const modules = getMountedModuleList();
const loadedModules = [];
const failedModules = [];

for (const mod of modules) {
  try {
    const { default: router } = await import(`./modules/${mod}/router.js`);
    app.use(`/api/${mod}`, router);
    app.use(`/${mod}`, router);
    loadedModules.push(mod);
    console.log(`[MODULE] Loaded /api/${mod} and /${mod}`);
  } catch (err) {
    failedModules.push({ module: mod, error: err.message });
    console.error(`[ERROR] Failed to load module ${mod}:`, err);
  }
}

// Enterprise Module Registry & Health Discovery Endpoint
app.get(['/api/system/modules', '/system/modules'], (req, res) => {
  res.json({
    totalMounted: loadedModules.length,
    failedCount: failedModules.length,
    loadedModules,
    failedModules,
    domains: ENTERPRISE_DOMAINS,
    legacyAliases: LEGACY_MODULE_ALIASES
  });
});

// Ping Route
app.get(['/api/ping', '/ping'], (req, res) => {
  res.json({
    status: 'healthy',
    message: 'Aran ERP Server is running!',
    timestamp: new Date()
  });
});

// Socket Connections
io.on('connection', (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Ping-pong for latency tests
  socket.on('ping', (callback) => {
    if (typeof callback === 'function') callback();
  });

  // Relay real-time production stage updates to client tracking dashboards
  socket.on('update-stage', (data) => {
    console.log('Production Stage Update:', data);
    io.emit('stage-updated', data);
  });

  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Aran ERP Backend v2 - AUTO DEPLOY TEST 3 - port ${PORT}`);
});
// Trigger nodemon restart comment 2
