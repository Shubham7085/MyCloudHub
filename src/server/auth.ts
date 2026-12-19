/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { db } from './db.js';
import { sendEmail, passwordResetEmail, otpEmail, emailConfigured } from './mailer.js';
import { APP_URL, cookieOptions, rateLimit, sha256, normalizeEmail, validEmail } from './security.js';
import { verifySession } from './authMiddleware.js';
import { getAccess, isViewer } from './roles.js';
const publicUser = async (user:any) => { const access = await getAccess(user.id, user.email); return { id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, timezone: user.timezone || 'Asia/Kolkata', language: user.language || 'English (India)', preferences: user.preferences || null, role: access.role, viewerOf: access.owners.map(o => ({ name: o.name, email: o.email })) }; };
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
const issueSession = (res:any,user:any)=>{const token=jwt.sign({userId:user.id,tv:user.token_version||0},JWT_SECRET!,{expiresIn:'7d'});res.cookie('auth_token',token,cookieOptions(7*24*60*60*1000));};

// SECURITY FIX: Strict JWT_SECRET check — no fallback, no hardcoded secret
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required. Set it in your .env or hosting dashboard before starting the server.');
}

const router = express.Router();

// Register with email OTP: name+email -> 6-digit code (10 min, hashed,
 // max 5 attempts, 60s resend cooldown) -> OTP+password creates account.
const otpDocId = (email: string) => sha256('signup:' + email);
const otpHash = (email: string, otp: string) => sha256(email + ':' + otp);

router.post('/register/send-otp', rateLimit({windowMs:3600000,max:10,keyByEmail:true}), async (req, res) => {
  try {
    const name = typeof req.body?.name==='string'?req.body.name.trim():''; const email=normalizeEmail(req.body?.email);
    if(name.length<2||name.length>100||!validEmail(email)) return res.status(400).json({error:'Valid name and email required'});
    const existing = await db.collection('users').where('email','==',email).get();
    if(!existing.empty) return res.status(400).json({error:'Email already exists. Please log in.'});
    if(!emailConfigured()) return res.status(503).json({error:'Email service is not set up — OTP cannot be sent.'});
    const ref = db.collection('signupOtps').doc(otpDocId(email));
    const prev = await ref.get();
    const last = prev.exists ? new Date(prev.data()!.last_sent_at||0).getTime() : 0;
    const wait = Math.ceil((60000-(Date.now()-last))/1000);
    if(wait>0) return res.status(429).json({error:`Please wait ${wait} seconds before requesting another OTP.`, retryAfter: wait});
    const otp = String(crypto.randomInt(100000,1000000));
    await ref.set({ name, email, otp_hash: otpHash(email,otp), attempts:0,
      expires_at:new Date(Date.now()+600000).toISOString(), last_sent_at:new Date().toISOString() });
    try { const mail=otpEmail(name,otp); await sendEmail(email,mail.subject,mail.html,mail.text); }
    catch(e){ await ref.delete().catch(()=>{}); console.error('OTP email failed:',(e as Error).message);
      return res.status(502).json({error:'OTP email could not be sent. Check the email address and try again.'}); }
    res.json({ success:true, message:'OTP sent. Please check your inbox and Spam folder.' });
  } catch(e){ console.error('Send OTP error:',e); res.status(500).json({error:'Internal server error'}); }
});

router.post('/register/verify', rateLimit({windowMs:3600000,max:20,keyByEmail:true}), async (req, res) => {
  try {
    const name = typeof req.body?.name==='string'?req.body.name.trim():''; const email=normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp==='string'?req.body.otp.trim():''; const password=req.body?.password;
    if(name.length<2||name.length>100||!validEmail(email)||!/^\d{6}$/.test(otp)||typeof password!=='string'||password.length<8||password.length>128)
      return res.status(400).json({error:'Valid name, email, 6-digit OTP and 8+ character password required'});
    const existing = await db.collection('users').where('email','==',email).get();
    if(!existing.empty) return res.status(400).json({error:'Email already exists. Please log in.'});
    const ref = db.collection('signupOtps').doc(otpDocId(email)); const doc = await ref.get();
    if(!doc.exists) return res.status(400).json({error:'OTP not found — please request an OTP first.'});
    const d:any = doc.data();
    if(new Date(d.expires_at) < new Date()){ await ref.delete(); return res.status(400).json({error:'OTP expired — please request a new one.'}); }
    if((d.attempts||0) >= 5){ await ref.delete(); return res.status(429).json({error:'Too many incorrect OTP attempts — request a new OTP.'}); }
    const ok = crypto.timingSafeEqual(Buffer.from(otpHash(email,otp)), Buffer.from(String(d.otp_hash||'')));
    if(!ok){ await ref.update({attempts:(d.attempts||0)+1});
      return res.status(400).json({error:`Incorrect OTP. ${4-(d.attempts||0)} attempts left.`}); }
    const hashedPassword = await bcrypt.hash(password,10);
    const newUserRef = db.collection('users').doc();
    const newUser:any = { id:newUserRef.id, name, email, password_hash:hashedPassword,
      email_verified:true, token_version:0, created_at:new Date().toISOString() };
    await newUserRef.set(newUser); await ref.delete();
    issueSession(res,newUser);
    res.status(201).json({ user: await publicUser(newUser) });
  } catch(e){ console.error('Verify OTP error:',e); res.status(500).json({error:'Internal server error'}); }
});

// Old direct register is closed — OTP flow above is the only signup path.
router.post('/register', (_req,res)=>res.status(400).json({error:'Verify your email OTP to create an account.'}));

// Login
router.post('/login', rateLimit({windowMs:900000,max:10,keyByEmail:true}), async (req, res) => {
  try {
    const email=normalizeEmail(req.body?.email); const password=typeof req.body?.password==='string'?req.body.password:'';

    let usersSnapshot = await db.collection('users').where('email', '==', email).get();
    if (usersSnapshot.empty && typeof req.body?.email==='string' && req.body.email!==email) usersSnapshot = await db.collection('users').where('email','==',req.body.email).get();
    const user = usersSnapshot.empty ? null : usersSnapshot.docs[0].data();
    const valid = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
    if (!user) return res.status(401).json({ error: 'Invalid email or password' });
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    issueSession(res,user);

    res.json({ user: await publicUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get Current User (Session check)
router.get('/me', async (req, res) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: 'Unauthorized' });
  const user = s.user;
  res.json({ user: await publicUser(user) });
});

// Logout
router.post('/logout', (req, res) => {
  res.clearCookie('auth_token', cookieOptions());
  res.json({ success: true });
});

// Forgot Password
router.post('/forgot-password', rateLimit({windowMs:3600000,max:5,keyByEmail:true}), async (req, res) => {
  try {
    const email=normalizeEmail(req.body?.email); if(!validEmail(email)) return res.json({success:true});
    const usersSnapshot = await db.collection('users').where('email', '==', email).get();
    if (usersSnapshot.empty) {
      // Don't reveal if email exists or not
      return res.json({ success: true });
    }
    const user = usersSnapshot.docs[0].data();

    // SECURITY FIX: Use cryptographically secure random token instead of Math.random()
    const resetToken = crypto.randomBytes(32).toString('hex');

    const old = await db.collection('passwordResetTokens').where('user_id','==',user.id).get();
    await Promise.all(old.docs.map(d=>d.ref.delete()));
    await db.collection('passwordResetTokens').add({ user_id: user.id, token_hash: sha256(resetToken), expires_at: new Date(Date.now() + 3600000).toISOString() });

    const appUrl = APP_URL;
    const resetUrl = `${appUrl}/reset-password?token=${resetToken}`;
    if (emailConfigured()) {
      try {
        const mail = passwordResetEmail(user.name || '', resetUrl, appUrl);
        await sendEmail(email, mail.subject, mail.html, mail.text);
      } catch (mailErr) {
        // Never log the token/link. Generic response either way.
        console.error('Password reset email failed:', (mailErr as Error).message);
      }
    } else if (process.env.NODE_ENV !== 'production') {
      console.log('Password reset email not configured (set SMTP_USER/SMTP_PASS or RESEND_API_KEY).');
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Reset Password
router.post('/reset-password', rateLimit({windowMs:3600000,max:10}), async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    // Hashed lookup only — no plaintext-token fallback.
    const tokenSnapshot = await db.collection('passwordResetTokens').where('token_hash', '==', sha256(String(token))).get();
    if (tokenSnapshot.empty) {
      return res.status(400).json({ error: 'Invalid or expired token' });
    }

    const tokenData = tokenSnapshot.docs[0].data();
    const expiryMs = tokenData.expires_at ? new Date(tokenData.expires_at).getTime() : NaN;
    if (!Number.isFinite(expiryMs) || expiryMs < Date.now()) {
      await tokenSnapshot.docs[0].ref.delete().catch(() => {});
      return res.status(400).json({ error: 'Token expired' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userDoc = await db.collection('users').doc(tokenData.user_id).get();
    await db.collection('users').doc(tokenData.user_id).update({ password_hash: hashedPassword, token_version: ((userDoc.data()?.token_version)||0)+1 });
    const all = await db.collection('passwordResetTokens').where('user_id','==',tokenData.user_id).get();
    await Promise.all(all.docs.map(d=>d.ref.delete()));

    res.json({ success: true });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Profile Update (partial — only provided fields)
router.patch('/profile', async (req, res) => {
  const session = await verifySession(req);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  if (isViewer(await getAccess(session.id, session.user.email)))
    return res.status(403).json({ error: 'Viewer access is read-only. Settings cannot be changed.', code: 'VIEWER_READ_ONLY' });
  try {
    const decoded = { userId: session.id };
    const { name, timezone, language, username, avatar, preferences } = req.body || {};
    const update: any = {};
    if (typeof name === 'string' && name.trim().length >= 2) update.name = name.trim();
    if (typeof timezone === 'string') update.timezone = timezone;
    if (typeof language === 'string') update.language = language;
    if (typeof username === 'string') update.username = username;
    if (typeof avatar === 'string') {
      if (avatar.length > 400000) return res.status(400).json({ error: 'Avatar image too large' });
      update.avatar = avatar;
    }
    if (preferences && typeof preferences === 'object') update.preferences = preferences;
    if (Object.keys(update).length) await db.collection('users').doc(decoded.userId).update(update);
    res.json({ success: true });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Change Password (verifies current password)
router.post('/change-password', rateLimit({windowMs:3600000,max:10}), async (req, res) => {
  const session = await verifySession(req);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = { userId: session.id };
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }
    const userDoc = await db.collection('users').doc(decoded.userId).get();
    if (!userDoc.exists) return res.status(401).json({ error: 'Unauthorized' });
    const user = userDoc.data()!;
    const valid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const updated={...user,password_hash:hashedPassword,token_version:(user.token_version||0)+1}; await db.collection('users').doc(decoded.userId).update({ password_hash: hashedPassword, token_version: updated.token_version }); issueSession(res,updated); res.json({ success: true });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
