import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

export const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET environment variable is required.');

export const APP_URL = (process.env.APP_URL || (process.env.NODE_ENV === 'production' ? 'https://my-cloud-hub.vercel.app' : 'http://localhost:3000')).replace(/\/$/, '');

export const cookieOptions = (maxAge?: number) => ({
  httpOnly: true,
  secure: APP_URL.startsWith('https://'),
  sameSite: 'lax' as const,
  path: '/',
  ...(maxAge ? { maxAge } : {}),
});

export function allowedOrigins(): string[] {
  const list = [APP_URL, ...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)];
  if (process.env.NODE_ENV !== 'production') list.push('http://localhost:3000', 'http://localhost:5173', 'capacitor://localhost', 'http://localhost');
  return [...new Set(list.map(o => o.replace(/\/$/, '')))];
}

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  // API responses are per-user: never cache by default. Media routes
  // (preview/thumb/stream) explicitly override with private max-age.
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // SAMEORIGIN (not DENY): the in-app PDF viewer frames our own stream URL.
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (APP_URL.startsWith('https://')) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

export function corsAndOriginCheck(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin?.replace(/\/$/, '');
  const allowed = allowedOrigins();
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, Range');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(origin && allowed.includes(origin) ? 204 : 403);
  // CSRF defense: state-changing API calls with an Origin must come from us.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && !allowed.includes(origin)) {
    return res.status(403).json({ error: 'Forbidden origin' });
  }
  next();
}

// Simple in-memory rate limiter (per serverless instance; stops casual brute force).
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(opts: { windowMs: number; max: number; keyByEmail?: boolean }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const email = opts.keyByEmail && typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const key = `${req.path}:${ip}:${email}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.resetAt < now) { b = { count: 0, resetAt: now + opts.windowMs }; buckets.set(key, b); }
    b.count++;
    if (buckets.size > 10000) for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
    if (b.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((b.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }
    next();
  };
}

// AES-256-GCM token encryption at rest. Without TOKEN_ENCRYPTION_KEY values
// stay plaintext (existing drives keep working); set the env to enable.
function encKey(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  try {
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) return b64;
    const hex = Buffer.from(raw, 'hex');
    if (hex.length === 32) return hex;
  } catch {}
  return crypto.createHash('sha256').update(raw).digest();
}
export const encryptionEnabled = () => !!encKey();
export function encryptToken(plain?: string | null): string | null | undefined {
  if (!plain) return plain;
  const key = encKey();
  if (!key || plain.startsWith('enc:v1:')) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `enc:v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}
export function decryptToken(value?: string | null): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith('enc:v1:')) return value;
  const key = encKey();
  if (!key) throw new Error('TOKEN_ENCRYPTION_KEY is required to decrypt stored Drive tokens');
  const [, , ivB64, tagB64, ctB64] = value.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const normalizeEmail = (e: unknown) => typeof e === 'string' ? e.trim().toLowerCase() : '';
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
export const validDriveId = (id: unknown) => typeof id === 'string' && (id === 'root' || /^[A-Za-z0-9_-]{5,200}$/.test(id));
export function contentDisposition(filename: string, inline = false) {
  const fallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\\r\n]/g, '_') || 'file';
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
