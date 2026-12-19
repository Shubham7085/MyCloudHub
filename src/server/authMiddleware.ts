import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.js';
import { JWT_SECRET } from './security.js';
import { getAccess, Access } from './roles.js';

export interface AuthRequest extends Request {
  user?: { id: string; email?: string; name?: string };
  access?: Access;
}

export async function verifySession(req: Request): Promise<{ id: string; user: any } | null> {
  const token = (req as any).cookies?.auth_token || req.headers['authorization']?.split(' ')[1];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET!) as any;
    const doc = await db.collection('users').doc(decoded.userId).get();
    if (!doc.exists) return null;
    const user = doc.data()!;
    if ((decoded.tv || 0) !== (user.token_version || 0)) return null;
    return { id: decoded.userId, user };
  } catch { return null; }
}

export const authenticateToken = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const s = await verifySession(req);
  req.user = s ? { id: s.id, email: s.user.email, name: s.user.name } : undefined;
  req.access = s ? await getAccess(s.id, s.user.email) : undefined;
  next();
};

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: 'Unauthorized' });
  req.user = { id: s.id, email: s.user.email, name: s.user.name };
  req.access = await getAccess(s.id, s.user.email);
  next();
};
