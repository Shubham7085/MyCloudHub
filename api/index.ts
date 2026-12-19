import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from '../src/server/auth.js';
import drivesRoutes from '../src/server/drives.js';
import { db } from '../src/server/db.js';
import { securityHeaders, corsAndOriginCheck } from '../src/server/security.js';
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(corsAndOriginCheck);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/api/auth', authRoutes);
app.use('/api/drives', drivesRoutes);
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
// DB reachability probe: returns only ok / Firestore error code, no data.
app.get('/api/health/db', async (_req, res) => {
  try {
    await db.collection('users').limit(1).get();
    res.json({ status: 'ok', db: 'ok' });
  } catch (e: any) {
    console.error('DB health check failed:', e?.code, e?.message);
    res.status(503).json({ status: 'error', db: 'error', code: e?.code ?? null });
  }
});
export default app;
