/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { db } from './db.js';
import { sendEmail, passwordResetEmail, emailConfigured } from './mailer.js';
import { APP_URL, cookieOptions, rateLimit, sha256, normalizeEmail, validEmail } from './security.js';
import { verifySession } from './authMiddleware.js';
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
const issueSession = (res:any,user:any)=>{const token=jwt.sign({userId:user.id,tv:user.token_version||0},JWT_SECRET!,{expiresIn:'7d'});res.cookie('auth_token',token,cookieOptions(7*24*60*60*1000));};

// SECURITY FIX: Strict JWT_SECRET check — no fallback, no hardcoded secret
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required. Set it in your .env or hosting dashboard before starting the server.');
}

const router = express.Router();

// Register
router.post('/register', rateLimit({windowMs:3600000,max:5,keyByEmail:true}), async (req, res) => {
  try {
    const name = typeof req.body?.name==='string'?req.body.name.trim():''; const email=normalizeEmail(req.body?.email); const password=req.body?.password;
    if(name.length<2||name.length>100||!validEmail(email)||typeof password!=='string'||password.length<8||password.length>128) return res.status(400).json({error:'Valid name, email and 8+ character password required'});

    // Check existing
    const usersSnapshot = await db.collection('users').where('email', '==', email).get();
    if (!usersSnapshot.empty) {
      return res.status(400).json({ error: 'Email already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const newUserRef = db.collection('users').doc();
    const newUser = {
      id: newUserRef.id,
      name,
      email,
      password_hash: hashedPassword, token_version: 0, created_at: new Date().toISOString(),
    };

    await newUserRef.set(newUser);

    issueSession(res,newUser);

    res.status(201).json({
      user: { id: newUser.id, name: newUser.name, email: newUser.email }
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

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

    res.json({
      user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, timezone: user.timezone || 'Asia/Kolkata', language: user.language || 'English (India)', preferences: user.preferences || null }
    });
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
  res.json({ user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, timezone: user.timezone || 'Asia/Kolkata', language: user.language || 'English (India)', preferences: user.preferences || null } });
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

    let tokenSnapshot = await db.collection('passwordResetTokens').where('token_hash', '==', sha256(String(token))).get();
    if (tokenSnapshot.empty) tokenSnapshot = await db.collection('passwordResetTokens').where('token','==',token).get();
    if (tokenSnapshot.empty) {
      return res.status(400).json({ error: 'Invalid or expired token' });
    }

    const tokenData = tokenSnapshot.docs[0].data();
    if (new Date(tokenData.expires_at) < new Date()) {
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
