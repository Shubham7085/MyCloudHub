import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.js';
import { JWT_SECRET } from './security.js';

export interface AuthRequest extends Request {
  user?: { id: string; email?: string; name?: string };
}

// Short in-memory cache: every API call (each thumbnail/stream/upload
// session) used to cost a Firestore read just to verify the session.
// With ~1000-file uploads and photo grids that burns the free-tier daily
// read quota fast. Cache per userId+token_version for 60s; a password
// change bumps token_version, so the new token misses cache and is
// checked fresh (the old token may linger up to 60s on one instance).
const sessionCache = new Map<string, { at: number; user: any }>();
const SESSION_CACHE_MS = 60_000;

export async function verifySession(req: Request): Promise<{ id: string; user: any } | null> {
  const token = (req as any).cookies?.auth_token || req.headers['authorization']?.split(' ')[1];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET!) as any;
    const key = `${decoded.userId}:${decoded.tv || 0}`;
    const hit = sessionCache.get(key);
    if (hit && Date.now() - hit.at < SESSION_CACHE_MS) return { id: decoded.userId, user: hit.user };
    const doc = await db.collection('users').doc(decoded.userId).get();
    if (!doc.exists) return null;
    const user = doc.data()!;
    if ((decoded.tv || 0) !== (user.token_version || 0)) return null;
    if (sessionCache.size > 500) sessionCache.clear();
    sessionCache.set(key, { at: Date.now(), user });
    return { id: decoded.userId, user };
  } catch { return null; }
}

export const authenticateToken = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const s = await verifySession(req);
  req.user = s ? { id: s.id, email: s.user.email, name: s.user.name } : undefined;
  next();
};

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: 'Unauthorized' });
  req.user = { id: s.id, email: s.user.email, name: s.user.name };
  next();
};
