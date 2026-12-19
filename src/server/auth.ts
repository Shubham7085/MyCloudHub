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
const publicUser = (user:any) => ({ id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, username_lower: user.username_lower || (user.username ? String(user.username).toLowerCase() : null), timezone: user.timezone || 'Asia/Kolkata', language: user.language || 'English (India)', preferences: user.preferences || null });

// ---- Unique usernames (case-insensitive) ----
// Display case is preserved in `username`; uniqueness is enforced on
// `username_lower` plus a claim document usernames/{lower} written in the
// same transaction as the user create/update, so two simultaneous signups
// cannot both win. Legacy users without username_lower are found by scan.
const RESERVED_USERNAMES = new Set(['admin','administrator','support','help','mycloudhub','root','system','api','login','register','settings','profile','drives','vault','null','undefined']);
export const normalizeUsername = (v: unknown) => typeof v === 'string' ? v.trim().replace(/^@+/, '') : '';
const usernameLower = (v: unknown) => normalizeUsername(v).toLowerCase();
const validUsername = (v: string) => /^[A-Za-z0-9][A-Za-z0-9._]{2,29}$/.test(v) && !v.endsWith('.') && !v.includes('..') && !RESERVED_USERNAMES.has(v.toLowerCase());
const USERNAME_FORMAT_ERROR = 'Username must be 3-30 characters: letters, numbers, dots or underscores, starting with a letter or number.';
const USERNAME_TAKEN_ERROR = 'Username is already taken. Please choose another username.';
let legacyUsernameCache: { at: number; map: Map<string, string> } | null = null;
async function usernameOwner(lower: string): Promise<string | null> {
  const claim = await db.collection('usernames').doc(lower).get();
  if (claim.exists && claim.data()?.user_id) return claim.data()!.user_id;
  const byLower = await db.collection('users').where('username_lower', '==', lower).limit(1).get();
  if (!byLower.empty) return byLower.docs[0].id;
  // Legacy scan reads every user doc — cache the map 60s so repeated
  // username checks do not burn Firestore read quota.
  const now = Date.now();
  if (!legacyUsernameCache || now - legacyUsernameCache.at > 60_000) {
    const legacy = await db.collection('users').select('username').get();
    const map = new Map<string, string>();
    for (const d of legacy.docs) { const l = usernameLower(d.data()?.username); if (l) map.set(l, d.id); }
    legacyUsernameCache = { at: now, map };
  }
  return legacyUsernameCache.map.get(lower) || null;
}
const usernameTaken = async (lower: string, exceptUserId?: string) => {
  const owner = await usernameOwner(lower);
  return !!owner && owner !== exceptUserId;
};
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


router.get('/username-available', rateLimit({windowMs:900000,max:60}), async (req, res) => {
  try {
    const username = normalizeUsername(req.query.username);
    if (!validUsername(username)) return res.json({ available: false, valid: false, error: USERNAME_FORMAT_ERROR });
    const session = await verifySession(req);
    const taken = await usernameTaken(username.toLowerCase(), session?.id);
    res.json({ available: !taken, valid: true, ...(taken ? { error: USERNAME_TAKEN_ERROR } : {}) });
  } catch(e){ console.error('Username check error:',e); res.status(500).json({error:'Could not check username. Please try again.'}); }
});

router.post('/register/send-otp', rateLimit({windowMs:3600000,max:10,keyByEmail:true}), async (req, res) => {
  try {
    const name = typeof req.body?.name==='string'?req.body.name.trim():''; const email=normalizeEmail(req.body?.email); const username=normalizeUsername(req.body?.username);
    if(name.length<2||name.length>100||!validEmail(email)) return res.status(400).json({error:'Valid name and email required'});
    if(!validUsername(username)) return res.status(400).json({error:USERNAME_FORMAT_ERROR, field:'username'});
    if(await usernameTaken(username.toLowerCase())) return res.status(409).json({error:USERNAME_TAKEN_ERROR, field:'username', code:'USERNAME_TAKEN'});
    const existing = await db.collection('users').where('email','==',email).get();
    if(!existing.empty) return res.status(400).json({error:'Email already exists. Please log in.'});
    if(!emailConfigured()) return res.status(503).json({error:'Email service is not set up — OTP cannot be sent.'});
    const ref = db.collection('signupOtps').doc(otpDocId(email));
    const prev = await ref.get();
    const last = prev.exists ? new Date(prev.data()!.last_sent_at||0).getTime() : 0;
    const wait = Math.ceil((60000-(Date.now()-last))/1000);
    if(wait>0) return res.status(429).json({error:`Please wait ${wait} seconds before requesting another OTP.`, retryAfter: wait});
    const otp = String(crypto.randomInt(100000,1000000));
    await ref.set({ name, email, username, username_lower: username.toLowerCase(), otp_hash: otpHash(email,otp), attempts:0,
      expires_at:new Date(Date.now()+600000).toISOString(), last_sent_at:new Date().toISOString() });
    try { const mail=otpEmail(name,otp,APP_URL); await sendEmail(email,mail.subject,mail.html,mail.text); }
    catch(e){ await ref.delete().catch(()=>{}); console.error('OTP email failed:',(e as Error).message);
      return res.status(502).json({error:'OTP email could not be sent. Check the email address and try again.'}); }
    res.json({ success:true, message:'OTP sent. If you do not see it in your inbox, please check your Spam and Promotions folders.' });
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
    const username = normalizeUsername(req.body?.username);
    const finalUsername = username || normalizeUsername(d.username);
    if(!validUsername(finalUsername)) return res.status(400).json({error:USERNAME_FORMAT_ERROR, field:'username'});
    if(d.username_lower && d.username_lower !== finalUsername.toLowerCase())
      return res.status(400).json({error:'Username does not match the OTP request. Please request a new OTP.', field:'username'});
    if(await usernameTaken(finalUsername.toLowerCase()))
      return res.status(409).json({error:USERNAME_TAKEN_ERROR, field:'username', code:'USERNAME_TAKEN'});
    const hashedPassword = await bcrypt.hash(password,10);
    const newUserRef = db.collection('users').doc();
    const newUser:any = { id:newUserRef.id, name, email, username:finalUsername, username_lower:finalUsername.toLowerCase(), password_hash:hashedPassword,
      email_verified:true, token_version:0, created_at:new Date().toISOString() };
    try {
      await db.runTransaction(async (tx:any) => {
        const claimRef = db.collection('usernames').doc(finalUsername.toLowerCase());
        const claim = await tx.get(claimRef);
        if (claim.exists && claim.data()?.user_id !== newUserRef.id) throw Object.assign(new Error(USERNAME_TAKEN_ERROR), { code:'USERNAME_TAKEN' });
        tx.set(newUserRef, newUser);
        tx.set(claimRef, { user_id:newUserRef.id, username:finalUsername, created_at:new Date().toISOString() });
      });
    } catch(e:any) {
      if(e?.code==='USERNAME_TAKEN') return res.status(409).json({error:USERNAME_TAKEN_ERROR, field:'username', code:'USERNAME_TAKEN'});
      throw e;
    }
    await ref.delete();
    issueSession(res,newUser);
    res.status(201).json({ user: publicUser(newUser) });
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

    res.json({ user: publicUser(user) });
  } catch (error: any) {
    console.error('Login error:', error?.code, error?.message);
    // Firestore free-tier daily quota exhausted (code 8) is not a wrong
    // password — say so plainly instead of a scary generic 500.
    if (error?.code === 8 || error?.code === 'resource-exhausted')
      return res.status(503).json({ error: 'Login is temporarily unavailable. Please try again in some time.', code: 'DB_QUOTA' });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get Current User (Session check)
router.get('/me', async (req, res) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: 'Unauthorized' });
  const user = s.user;
  res.json({ user: publicUser(user) });
});

// Logout
router.post('/logout', (_req, res) => {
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
  try {
    const decoded = { userId: session.id };
    const { name, timezone, language, username, avatar, preferences } = req.body || {};
    const update: any = {};
    if (typeof name === 'string' && name.trim().length >= 2) update.name = name.trim();
    if (typeof timezone === 'string') update.timezone = timezone;
    if (typeof language === 'string') update.language = language;
    let usernameChange: { display: string; lower: string } | null = null;
    if (typeof username === 'string' && username.trim() !== '') {
      const display = normalizeUsername(username);
      if (!validUsername(display)) return res.status(400).json({ error: USERNAME_FORMAT_ERROR, field: 'username' });
      if (await usernameTaken(display.toLowerCase(), decoded.userId))
        return res.status(409).json({ error: USERNAME_TAKEN_ERROR, field: 'username', code: 'USERNAME_TAKEN' });
      usernameChange = { display, lower: display.toLowerCase() };
      update.username = display; update.username_lower = display.toLowerCase();
    }
    if (typeof avatar === 'string') {
      if (avatar.length > 400000) return res.status(400).json({ error: 'Avatar image too large' });
      update.avatar = avatar;
    }
    if (preferences && typeof preferences === 'object') update.preferences = preferences;
    if (usernameChange) {
      try {
        await db.runTransaction(async (tx:any) => {
          const userRef = db.collection('users').doc(decoded.userId);
          const userDoc = await tx.get(userRef);
          if (!userDoc.exists) throw Object.assign(new Error('Unauthorized'), { code:'UNAUTHORIZED' });
          const claimRef = db.collection('usernames').doc(usernameChange!.lower);
          const claim = await tx.get(claimRef);
          if (claim.exists && claim.data()?.user_id !== decoded.userId)
            throw Object.assign(new Error(USERNAME_TAKEN_ERROR), { code:'USERNAME_TAKEN' });
          const oldLower = usernameLower(userDoc.data()?.username_lower || userDoc.data()?.username);
          if (oldLower && oldLower !== usernameChange!.lower) {
            const oldClaimRef = db.collection('usernames').doc(oldLower);
            const oldClaim = await tx.get(oldClaimRef);
            if (oldClaim.exists && oldClaim.data()?.user_id === decoded.userId) tx.delete(oldClaimRef);
          }
          tx.update(userRef, update);
          tx.set(claimRef, { user_id: decoded.userId, username: usernameChange!.display, updated_at: new Date().toISOString() }, { merge: true });
        });
      } catch(e:any) {
        if(e?.code==='USERNAME_TAKEN') return res.status(409).json({ error: USERNAME_TAKEN_ERROR, field:'username', code:'USERNAME_TAKEN' });
        if(e?.code==='UNAUTHORIZED') return res.status(401).json({ error:'Unauthorized' });
        throw e;
      }
    } else if (Object.keys(update).length) {
      await db.collection('users').doc(decoded.userId).update(update);
    }
    res.json({ success: true, ...(usernameChange ? { username: usernameChange.display } : {}) });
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
