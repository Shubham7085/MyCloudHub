var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// api/index.ts
var index_exports = {};
__export(index_exports, {
  default: () => index_default
});
module.exports = __toCommonJS(index_exports);
var import_express3 = __toESM(require("express"), 1);
var import_cookie_parser = __toESM(require("cookie-parser"), 1);

// src/server/auth.ts
var import_express = __toESM(require("express"), 1);
var import_bcryptjs = __toESM(require("bcryptjs"), 1);
var import_jsonwebtoken2 = __toESM(require("jsonwebtoken"), 1);
var import_crypto2 = __toESM(require("crypto"), 1);

// src/server/db.ts
var import_app = require("firebase-admin/app");
var import_firestore = require("firebase-admin/firestore");
if (!(0, import_app.getApps)().length) {
  const serviceAccountStr = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountStr) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(serviceAccountStr);
    } catch (e) {
      try {
        serviceAccount = JSON.parse(Buffer.from(serviceAccountStr, "base64").toString("utf8"));
      } catch (e2) {
        throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY is invalid. Must be JSON or base64 encoded JSON.");
      }
    }
    (0, import_app.initializeApp)({ credential: (0, import_app.cert)(serviceAccount) });
  } else {
    try {
      (0, import_app.initializeApp)({ credential: (0, import_app.applicationDefault)() });
    } catch (e) {
      throw new Error("Firebase init failed. Set FIREBASE_SERVICE_ACCOUNT_KEY env var in Vercel.");
    }
  }
}
var db = (0, import_firestore.getFirestore)();

// src/server/mailer.ts
var import_nodemailer = __toESM(require("nodemailer"), 1);
function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY || process.env.SMTP_USER && process.env.SMTP_PASS);
}
function fromAddress() {
  if (process.env.EMAIL_FROM) return process.env.EMAIL_FROM;
  if (process.env.SMTP_USER) return `MyCloudHub <${process.env.SMTP_USER}>`;
  return "MyCloudHub <onboarding@resend.dev>";
}
async function sendEmail(to, subject, html, text) {
  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from: fromAddress(), to: [to], reply_to: process.env.SMTP_USER || void 0, subject, html, text })
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Resend email failed (${res.status}): ${body.slice(0, 200)}`);
    }
    return true;
  }
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transporter = import_nodemailer.default.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
    await transporter.sendMail({ from: fromAddress(), replyTo: process.env.SMTP_USER || void 0, to, subject, html, text, headers: { "X-Entity-Ref-ID": `mycloudhub-${Date.now()}` } });
    return true;
  }
  return false;
}
function passwordResetEmail(name, resetUrl, appUrl) {
  const safeName = (name || "there").replace(/[<>&"]/g, "");
  const subject = "Your MyCloudHub password reset link";
  const text = [
    `Hi ${safeName},`,
    "",
    "We received a request to reset your MyCloudHub password.",
    `Reset link (valid for 1 hour, one-time use): ${resetUrl}`,
    "",
    "If you did not request this, ignore this email \u2014 your password will not change.",
    "",
    "\u2014 MyCloudHub \xB7 Store \xB7 Sync \xB7 Access Anywhere"
  ].join("\n");
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#eef1ff;font-family:Inter,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:linear-gradient(135deg,#dbe4ff,#f3e8ff);padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:rgba(255,255,255,.92);border-radius:24px;overflow:hidden;box-shadow:0 20px 50px rgba(79,70,229,.18);">
<tr><td style="padding:28px 32px 8px;text-align:center;">
<img src="${appUrl}/logo-icon.png" alt="MyCloudHub" width="72" style="display:block;margin:0 auto 10px;">
<div style="font-size:26px;font-weight:800;color:#0f1e4d;">MyCloud<span style="background:linear-gradient(90deg,#2563eb,#9333ea);-webkit-background-clip:text;background-clip:text;color:#6d28d9;">Hub</span></div>
<div style="font-size:12px;letter-spacing:2px;color:#64748b;margin-top:4px;">STORE \xB7 SYNC \xB7 ACCESS ANYWHERE</div>
</td></tr>
<tr><td style="padding:20px 32px 8px;color:#1e293b;font-size:15px;line-height:1.65;">
<p style="margin:0 0 12px;">Hi <strong>${safeName}</strong>,</p>
<p style="margin:0 0 12px;">We received a request to reset your MyCloudHub password. Tap the button below to set a new one.</p>
<p style="margin:0 0 20px;color:#475569;">Tap the button below to reset your password. This link is valid for <strong>1 hour</strong> and can be used only <strong>once</strong>.</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td style="border-radius:999px;background:linear-gradient(90deg,#2563eb,#9333ea);">
<a href="${resetUrl}" style="display:inline-block;padding:14px 34px;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;border-radius:999px;">Reset Password</a>
</td></tr></table>
<p style="margin:22px 0 18px;font-size:13px;color:#64748b;">If the button does not work, copy the link from the plain-text part of this email into your browser.</p>
<p style="margin:0;font-size:13px;color:#64748b;">If you did not request this, ignore this email \u2014 your password will not change.</p>
</td></tr>
<tr><td style="padding:18px 32px 26px;text-align:center;font-size:12px;color:#94a3b8;">MyCloudHub \xB7 Your files are safe and synced.</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject, html, text };
}
function otpEmail(name, otp) {
  const safeName = (name || "there").replace(/[<>&"]/g, "");
  const subject = "Your MyCloudHub verification code";
  const text = [
    `Hi ${safeName},`,
    "",
    `Your MyCloudHub verification code is: ${otp}`,
    "",
    "This code is valid for 10 minutes. Enter it on the website to create your account.",
    "If you did not request this, ignore this email.",
    "",
    "\u2014 MyCloudHub"
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#eef1ff;font-family:Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:24px;padding:32px;">
<tr><td style="text-align:center;color:#0f1e4d;font-size:24px;font-weight:800;">MyCloudHub</td></tr>
<tr><td style="padding-top:18px;color:#1e293b;font-size:15px;line-height:1.65;">
<p style="margin:0 0 12px;">Hi <strong>${safeName}</strong>,</p>
<p style="margin:0 0 16px;">Your verification code to create your account is below. This code is valid for <strong>10 minutes</strong>.</p>
<div style="text-align:center;font-size:36px;font-weight:800;letter-spacing:10px;color:#4f46e5;background:#eef2ff;border-radius:16px;padding:16px 8px;">${otp}</div>
<p style="margin:18px 0 0;font-size:13px;color:#64748b;">If you did not request this, ignore this email. Do not share the code with anyone.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}

// src/server/security.ts
var import_crypto = __toESM(require("crypto"), 1);
var JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error("JWT_SECRET environment variable is required.");
var APP_URL = (process.env.APP_URL || (process.env.NODE_ENV === "production" ? "https://my-cloud-hub.vercel.app" : "http://localhost:3000")).replace(/\/$/, "");
var cookieOptions = (maxAge) => ({
  httpOnly: true,
  secure: APP_URL.startsWith("https://"),
  sameSite: "lax",
  path: "/",
  ...maxAge ? { maxAge } : {}
});
function allowedOrigins() {
  const list = [APP_URL, ...(process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)];
  if (process.env.NODE_ENV !== "production") list.push("http://localhost:3000", "http://localhost:5173", "capacitor://localhost", "http://localhost");
  return [...new Set(list.map((o) => o.replace(/\/$/, "")))];
}
function securityHeaders(req, res, next) {
  if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (APP_URL.startsWith("https://")) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
}
function corsAndOriginCheck(req, res, next) {
  const origin = req.headers.origin?.replace(/\/$/, "");
  const allowed = allowedOrigins();
  if (origin && allowed.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, PUT, PATCH, DELETE");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, Range");
  }
  if (req.method === "OPTIONS") return res.sendStatus(origin && allowed.includes(origin) ? 204 : 403);
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && !allowed.includes(origin)) {
    return res.status(403).json({ error: "Forbidden origin" });
  }
  next();
}
var buckets = /* @__PURE__ */ new Map();
function rateLimit(opts) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const email = opts.keyByEmail && typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const key = `${req.path}:${ip}:${email}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.resetAt < now) {
      b = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, b);
    }
    b.count++;
    if (buckets.size > 1e4) {
      for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
    }
    if (b.count > opts.max) {
      res.setHeader("Retry-After", String(Math.ceil((b.resetAt - now) / 1e3)));
      return res.status(429).json({ error: "Too many attempts. Please try again later." });
    }
    next();
  };
}
function encKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  try {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) return b64;
    const hex = Buffer.from(raw, "hex");
    if (hex.length === 32) return hex;
  } catch {
  }
  return import_crypto.default.createHash("sha256").update(raw).digest();
}
var encryptionEnabled = () => !!encKey();
function encryptToken(plain) {
  if (!plain) return plain;
  const key = encKey();
  if (!key || plain.startsWith("enc:v1:")) return plain;
  const iv = import_crypto.default.randomBytes(12);
  const cipher = import_crypto.default.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}
function decryptToken(value) {
  if (!value) return void 0;
  if (!value.startsWith("enc:v1:")) return value;
  const key = encKey();
  if (!key) throw new Error("TOKEN_ENCRYPTION_KEY is required to decrypt stored Drive tokens");
  const [, , ivB64, tagB64, ctB64] = value.split(":");
  const decipher = import_crypto.default.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}
var sha256 = (s) => import_crypto.default.createHash("sha256").update(s).digest("hex");
var normalizeEmail = (e) => typeof e === "string" ? e.trim().toLowerCase() : "";
var validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
var validDriveId = (id) => typeof id === "string" && (id === "root" || /^[A-Za-z0-9_-]{5,200}$/.test(id));
function contentDisposition(filename, inline = false) {
  const fallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\\r\n]/g, "_") || "file";
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// src/server/authMiddleware.ts
var import_jsonwebtoken = __toESM(require("jsonwebtoken"), 1);
async function verifySession(req) {
  const token = req.cookies?.auth_token || req.headers["authorization"]?.split(" ")[1];
  if (!token) return null;
  try {
    const decoded = import_jsonwebtoken.default.verify(token, JWT_SECRET);
    const doc = await db.collection("users").doc(decoded.userId).get();
    if (!doc.exists) return null;
    const user = doc.data();
    if ((decoded.tv || 0) !== (user.token_version || 0)) return null;
    return { id: decoded.userId, user };
  } catch {
    return null;
  }
}
var requireAuth = async (req, res, next) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: "Unauthorized" });
  req.user = { id: s.id, email: s.user.email, name: s.user.name };
  next();
};

// src/server/auth.ts
var DUMMY_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
var issueSession = (res, user) => {
  const token = import_jsonwebtoken2.default.sign({ userId: user.id, tv: user.token_version || 0 }, JWT_SECRET2, { expiresIn: "7d" });
  res.cookie("auth_token", token, cookieOptions(7 * 24 * 60 * 60 * 1e3));
};
var JWT_SECRET2 = process.env.JWT_SECRET;
if (!JWT_SECRET2) {
  throw new Error("JWT_SECRET environment variable is required. Set it in your .env or hosting dashboard before starting the server.");
}
var router = import_express.default.Router();
var otpDocId = (email) => sha256("signup:" + email);
var otpHash = (email, otp) => sha256(email + ":" + otp);
router.post("/register/send-otp", rateLimit({ windowMs: 36e5, max: 10, keyByEmail: true }), async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = normalizeEmail(req.body?.email);
    if (name.length < 2 || name.length > 100 || !validEmail(email)) return res.status(400).json({ error: "Valid name and email required" });
    const existing = await db.collection("users").where("email", "==", email).get();
    if (!existing.empty) return res.status(400).json({ error: "Email already exists. Please log in." });
    if (!emailConfigured()) return res.status(503).json({ error: "Email service is not set up \u2014 OTP cannot be sent." });
    const ref = db.collection("signupOtps").doc(otpDocId(email));
    const prev = await ref.get();
    const last = prev.exists ? new Date(prev.data().last_sent_at || 0).getTime() : 0;
    const wait = Math.ceil((6e4 - (Date.now() - last)) / 1e3);
    if (wait > 0) return res.status(429).json({ error: `Please wait ${wait} seconds before requesting another OTP.`, retryAfter: wait });
    const otp = String(import_crypto2.default.randomInt(1e5, 1e6));
    await ref.set({
      name,
      email,
      otp_hash: otpHash(email, otp),
      attempts: 0,
      expires_at: new Date(Date.now() + 6e5).toISOString(),
      last_sent_at: (/* @__PURE__ */ new Date()).toISOString()
    });
    try {
      const mail = otpEmail(name, otp);
      await sendEmail(email, mail.subject, mail.html, mail.text);
    } catch (e) {
      await ref.delete().catch(() => {
      });
      console.error("OTP email failed:", e.message);
      return res.status(502).json({ error: "OTP email could not be sent. Check the email address and try again." });
    }
    res.json({ success: true, message: "OTP sent. Please check your inbox and Spam folder." });
  } catch (e) {
    console.error("Send OTP error:", e);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.post("/register/verify", rateLimit({ windowMs: 36e5, max: 20, keyByEmail: true }), async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
    const password = req.body?.password;
    if (name.length < 2 || name.length > 100 || !validEmail(email) || !/^\d{6}$/.test(otp) || typeof password !== "string" || password.length < 8 || password.length > 128)
      return res.status(400).json({ error: "Valid name, email, 6-digit OTP and 8+ character password required" });
    const existing = await db.collection("users").where("email", "==", email).get();
    if (!existing.empty) return res.status(400).json({ error: "Email already exists. Please log in." });
    const ref = db.collection("signupOtps").doc(otpDocId(email));
    const doc = await ref.get();
    if (!doc.exists) return res.status(400).json({ error: "OTP not found \u2014 please request an OTP first." });
    const d = doc.data();
    if (new Date(d.expires_at) < /* @__PURE__ */ new Date()) {
      await ref.delete();
      return res.status(400).json({ error: "OTP expired \u2014 please request a new one." });
    }
    if ((d.attempts || 0) >= 5) {
      await ref.delete();
      return res.status(429).json({ error: "Too many incorrect OTP attempts \u2014 request a new OTP." });
    }
    const ok = import_crypto2.default.timingSafeEqual(Buffer.from(otpHash(email, otp)), Buffer.from(String(d.otp_hash || "")));
    if (!ok) {
      await ref.update({ attempts: (d.attempts || 0) + 1 });
      return res.status(400).json({ error: `Incorrect OTP. ${4 - (d.attempts || 0)} attempts left.` });
    }
    const hashedPassword = await import_bcryptjs.default.hash(password, 10);
    const newUserRef = db.collection("users").doc();
    const newUser = {
      id: newUserRef.id,
      name,
      email,
      password_hash: hashedPassword,
      email_verified: true,
      token_version: 0,
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    await newUserRef.set(newUser);
    await ref.delete();
    issueSession(res, newUser);
    res.status(201).json({ user: { id: newUser.id, name: newUser.name, email: newUser.email } });
  } catch (e) {
    console.error("Verify OTP error:", e);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.post("/register", (_req, res) => res.status(400).json({ error: "Verify your email OTP to create an account." }));
router.post("/login", rateLimit({ windowMs: 9e5, max: 10, keyByEmail: true }), async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    let usersSnapshot = await db.collection("users").where("email", "==", email).get();
    if (usersSnapshot.empty && typeof req.body?.email === "string" && req.body.email !== email) usersSnapshot = await db.collection("users").where("email", "==", req.body.email).get();
    const user = usersSnapshot.empty ? null : usersSnapshot.docs[0].data();
    const valid = await import_bcryptjs.default.compare(password, user?.password_hash || DUMMY_HASH);
    if (!user) return res.status(401).json({ error: "Invalid email or password" });
    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    issueSession(res, user);
    res.json({
      user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, timezone: user.timezone || "Asia/Kolkata", language: user.language || "English (India)", preferences: user.preferences || null }
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.get("/me", async (req, res) => {
  const s = await verifySession(req);
  if (!s) return res.status(401).json({ error: "Unauthorized" });
  const user = s.user;
  res.json({ user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar || null, username: user.username || null, timezone: user.timezone || "Asia/Kolkata", language: user.language || "English (India)", preferences: user.preferences || null } });
});
router.post("/logout", (req, res) => {
  res.clearCookie("auth_token", cookieOptions());
  res.json({ success: true });
});
router.post("/forgot-password", rateLimit({ windowMs: 36e5, max: 5, keyByEmail: true }), async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!validEmail(email)) return res.json({ success: true });
    const usersSnapshot = await db.collection("users").where("email", "==", email).get();
    if (usersSnapshot.empty) {
      return res.json({ success: true });
    }
    const user = usersSnapshot.docs[0].data();
    const resetToken = import_crypto2.default.randomBytes(32).toString("hex");
    const old = await db.collection("passwordResetTokens").where("user_id", "==", user.id).get();
    await Promise.all(old.docs.map((d) => d.ref.delete()));
    await db.collection("passwordResetTokens").add({ user_id: user.id, token_hash: sha256(resetToken), expires_at: new Date(Date.now() + 36e5).toISOString() });
    const appUrl = APP_URL;
    const resetUrl = `${appUrl}/reset-password?token=${resetToken}`;
    if (emailConfigured()) {
      try {
        const mail = passwordResetEmail(user.name || "", resetUrl, appUrl);
        await sendEmail(email, mail.subject, mail.html, mail.text);
      } catch (mailErr) {
        console.error("Password reset email failed:", mailErr.message);
      }
    } else if (process.env.NODE_ENV !== "production") {
      console.log("Password reset email not configured (set SMTP_USER/SMTP_PASS or RESEND_API_KEY).");
    }
    res.json({ success: true });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.post("/reset-password", rateLimit({ windowMs: 36e5, max: 10 }), async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || String(password).length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }
    const tokenSnapshot = await db.collection("passwordResetTokens").where("token_hash", "==", sha256(String(token))).get();
    if (tokenSnapshot.empty) {
      return res.status(400).json({ error: "Invalid or expired token" });
    }
    const tokenData = tokenSnapshot.docs[0].data();
    const expiryMs = tokenData.expires_at ? new Date(tokenData.expires_at).getTime() : NaN;
    if (!Number.isFinite(expiryMs) || expiryMs < Date.now()) {
      await tokenSnapshot.docs[0].ref.delete().catch(() => {
      });
      return res.status(400).json({ error: "Token expired" });
    }
    const hashedPassword = await import_bcryptjs.default.hash(password, 10);
    const userDoc = await db.collection("users").doc(tokenData.user_id).get();
    await db.collection("users").doc(tokenData.user_id).update({ password_hash: hashedPassword, token_version: (userDoc.data()?.token_version || 0) + 1 });
    const all = await db.collection("passwordResetTokens").where("user_id", "==", tokenData.user_id).get();
    await Promise.all(all.docs.map((d) => d.ref.delete()));
    res.json({ success: true });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.patch("/profile", async (req, res) => {
  const session = await verifySession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });
  try {
    const decoded = { userId: session.id };
    const { name, timezone, language, username, avatar, preferences } = req.body || {};
    const update = {};
    if (typeof name === "string" && name.trim().length >= 2) update.name = name.trim();
    if (typeof timezone === "string") update.timezone = timezone;
    if (typeof language === "string") update.language = language;
    if (typeof username === "string") update.username = username;
    if (typeof avatar === "string") {
      if (avatar.length > 4e5) return res.status(400).json({ error: "Avatar image too large" });
      update.avatar = avatar;
    }
    if (preferences && typeof preferences === "object") update.preferences = preferences;
    if (Object.keys(update).length) await db.collection("users").doc(decoded.userId).update(update);
    res.json({ success: true });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
router.post("/change-password", rateLimit({ windowMs: 36e5, max: 10 }), async (req, res) => {
  const session = await verifySession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });
  try {
    const decoded = { userId: session.id };
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters" });
    }
    const userDoc = await db.collection("users").doc(decoded.userId).get();
    if (!userDoc.exists) return res.status(401).json({ error: "Unauthorized" });
    const user = userDoc.data();
    const valid = await import_bcryptjs.default.compare(currentPassword, user.password_hash);
    if (!valid) return res.status(400).json({ error: "Current password is incorrect" });
    const hashedPassword = await import_bcryptjs.default.hash(newPassword, 10);
    const updated = { ...user, password_hash: hashedPassword, token_version: (user.token_version || 0) + 1 };
    await db.collection("users").doc(decoded.userId).update({ password_hash: hashedPassword, token_version: updated.token_version });
    issueSession(res, updated);
    res.json({ success: true });
  } catch (err) {
    console.error("Change password error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
var auth_default = router;

// src/server/drives.ts
var import_multer = __toESM(require("multer"), 1);
var import_stream = require("stream");
var import_express2 = __toESM(require("express"), 1);
var import_googleapis = require("googleapis");
var import_crypto3 = __toESM(require("crypto"), 1);
var import_bcryptjs2 = __toESM(require("bcryptjs"), 1);
var router2 = import_express2.default.Router();
var upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
var sanitizeDrive = (d, id) => ({ id: d.id || id, provider: d.provider, provider_account_id: d.provider_account_id, email: d.email, name: d.name, avatar_url: d.avatar_url, used_space: d.used_space, total_space: d.total_space, status: d.status, last_sync: d.last_sync });
var getBaseUrl = (_req) => APP_URL;
var getOAuth2Client = (req) => {
  return new import_googleapis.google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${getBaseUrl(req)}/api/drives/google/callback`
  );
};
var isInvalidGrant = (error) => {
  const msg = String(error?.message || "");
  const code = error?.response?.data?.error || error?.code;
  return msg.includes("invalid_grant") || code === "invalid_grant";
};
var getDriveAuth = (req, driveDoc, driveRecord) => {
  const client = getOAuth2Client(req);
  client.setCredentials({
    access_token: decryptToken(driveRecord.access_token),
    refresh_token: decryptToken(driveRecord.refresh_token),
    expiry_date: driveRecord.expires_at ? new Date(driveRecord.expires_at).getTime() : void 0
  });
  client.on("tokens", (tokens) => {
    const update = {};
    if (tokens.access_token) update.access_token = encryptToken(tokens.access_token);
    if (tokens.refresh_token) update.refresh_token = encryptToken(tokens.refresh_token);
    if (tokens.expiry_date) update.expires_at = new Date(tokens.expiry_date).toISOString();
    if (Object.keys(update).length) {
      update.status = "healthy";
      driveDoc.ref.update(update).catch((e) => console.error("Token save failed:", e));
    }
  });
  if (encryptionEnabled() && (driveRecord.access_token && !String(driveRecord.access_token).startsWith("enc:v1:") || driveRecord.refresh_token && !String(driveRecord.refresh_token).startsWith("enc:v1:"))) {
    driveDoc.ref.update({ access_token: encryptToken(decryptToken(driveRecord.access_token)), refresh_token: encryptToken(decryptToken(driveRecord.refresh_token)) }).catch(() => {
    });
  }
  return client;
};
var sendDriveError = async (res, error, driveDoc, fallback) => {
  if (isInvalidGrant(error)) {
    try {
      await driveDoc?.ref.update({ status: "error" });
    } catch {
    }
    if (!res.headersSent) {
      return res.status(401).json({
        error: "Google Drive access expired. Please reconnect this drive.",
        code: "REAUTH_REQUIRED",
        driveId: driveDoc?.id
      });
    }
    return;
  }
  console.error(fallback + ":", error);
  if (!res.headersSent) res.status(500).json({ error: fallback });
};
router2.get("/google/connect", requireAuth, async (req, res) => {
  try {
    const oauth2Client = getOAuth2Client(req);
    const scopes = [
      "https://www.googleapis.com/auth/drive",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/userinfo.profile"
    ];
    let loginHint;
    const reconnectId = req.query.driveId;
    if (reconnectId) {
      const d = await db.collection("drives").doc(reconnectId).get();
      if (d.exists && d.data().user_id === req.user.id) loginHint = d.data().email;
    }
    const nonce = import_crypto3.default.randomBytes(32).toString("hex");
    await db.collection("oauthStates").doc(sha256(nonce)).set({ user_id: req.user.id, expires_at: new Date(Date.now() + 10 * 6e4).toISOString() });
    const payload = Buffer.from(JSON.stringify({ u: req.user.id, n: nonce, exp: Date.now() + 10 * 6e4 })).toString("base64url");
    const sig = import_crypto3.default.createHmac("sha256", JWT_SECRET).update(payload).digest("base64url");
    const url = oauth2Client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: scopes,
      state: `${payload}.${sig}`,
      ...loginHint ? { login_hint: loginHint } : {}
    });
    res.redirect(url);
  } catch (error) {
    console.error("Error initiating Google OAuth:", error);
    res.redirect("/drives?error=" + encodeURIComponent("Failed to initiate connection."));
  }
});
router2.get("/google/callback", async (req, res) => {
  try {
    const { code, error, state } = req.query;
    if (error) {
      console.error("OAuth error from Google:", error);
      return res.redirect("/drives?error=" + encodeURIComponent(error));
    }
    if (!code || !state) {
      return res.redirect("/drives?error=" + encodeURIComponent("Missing code or state"));
    }
    const [payload, sig] = String(state).split(".");
    const expected = payload ? import_crypto3.default.createHmac("sha256", JWT_SECRET).update(payload).digest("base64url") : "";
    if (!payload || !sig || sig.length !== expected.length || !import_crypto3.default.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.redirect("/drives?error=" + encodeURIComponent("Invalid OAuth state"));
    let stateData;
    try {
      stateData = JSON.parse(Buffer.from(payload, "base64url").toString());
    } catch {
      return res.redirect("/drives?error=" + encodeURIComponent("Invalid OAuth state"));
    }
    if (!stateData.u || !stateData.n || stateData.exp < Date.now()) return res.redirect("/drives?error=" + encodeURIComponent("OAuth link expired, please try again"));
    const nonceDoc = await db.collection("oauthStates").doc(sha256(stateData.n)).get();
    if (!nonceDoc.exists || nonceDoc.data().user_id !== stateData.u) return res.redirect("/drives?error=" + encodeURIComponent("Invalid OAuth state"));
    await nonceDoc.ref.delete();
    const session = await verifySession(req);
    if (!session || session.id !== stateData.u) return res.redirect("/login?error=" + encodeURIComponent("Please sign in again to connect Drive"));
    const userId = stateData.u;
    const oauth2Client = getOAuth2Client(req);
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    const oauth2 = import_googleapis.google.oauth2({ version: "v2", auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    const providerAccountId = userInfo.data.id;
    const email = userInfo.data.email;
    const name = userInfo.data.name;
    const avatar = userInfo.data.picture;
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const about = await drive.about.get({ fields: "storageQuota" });
    const quota = about.data.storageQuota;
    const totalSpace = parseInt(quota?.limit || "0", 10);
    const usedSpace = parseInt(quota?.usage || "0", 10);
    const existingDriveSnapshot = await db.collection("drives").where("user_id", "==", userId).where("provider", "==", "google").where("provider_account_id", "==", providerAccountId).get();
    if (existingDriveSnapshot.empty) {
      const allDrives = await db.collection("drives").where("user_id", "==", userId).where("provider", "==", "google").get();
      if (allDrives.size >= 20) {
        return res.redirect("/drives?error=" + encodeURIComponent("Maximum of 20 Google Drive accounts reached."));
      }
    }
    const newDriveData = {
      user_id: userId,
      provider: "google",
      provider_account_id: providerAccountId,
      email,
      name,
      avatar_url: avatar,
      access_token: encryptToken(tokens.access_token),
      expires_at: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
      used_space: usedSpace,
      total_space: totalSpace,
      status: "healthy",
      last_sync: (/* @__PURE__ */ new Date()).toISOString(),
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (!existingDriveSnapshot.empty) {
      const existingDoc = existingDriveSnapshot.docs[0];
      newDriveData.refresh_token = tokens.refresh_token ? encryptToken(tokens.refresh_token) : existingDoc.data().refresh_token;
      await existingDoc.ref.update(newDriveData);
    } else {
      newDriveData.refresh_token = encryptToken(tokens.refresh_token);
      newDriveData.created_at = (/* @__PURE__ */ new Date()).toISOString();
      const newRef = db.collection("drives").doc();
      newDriveData.id = newRef.id;
      await newRef.set(newDriveData);
    }
    res.redirect("/drives?connected=true");
  } catch (error) {
    console.error("Google OAuth callback error:", error);
    res.redirect("/drives?error=" + encodeURIComponent("Failed to connect to Google Drive."));
  }
});
router2.get("/", requireAuth, async (req, res) => {
  try {
    const drivesSnapshot = await db.collection("drives").where("user_id", "==", req.user.id).get();
    const sanitizedDrives = drivesSnapshot.docs.map((doc) => sanitizeDrive(doc.data(), doc.id));
    res.json({ drives: sanitizedDrives });
  } catch (error) {
    console.error("Error fetching drives:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});
var vaultKey = (driveId, fileId) => `${driveId}_${fileId}`;
async function vaultSet(userId) {
  try {
    const snap = await db.collection("vaultItems").where("user_id", "==", userId).get();
    return new Set(snap.docs.map((d) => vaultKey(d.data().driveId, d.data().fileId)));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
var signVaultToken = (userId) => {
  const exp = Date.now() + 15 * 6e4;
  const sig = import_crypto3.default.createHmac("sha256", JWT_SECRET).update(`vault:${userId}:${exp}`).digest("base64url");
  return `${exp}.${sig}`;
};
var validVaultToken = (userId, token) => {
  const [exp, sig] = String(token || "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = import_crypto3.default.createHmac("sha256", JWT_SECRET).update(`vault:${userId}:${exp}`).digest("base64url");
  return sig.length === expected.length && import_crypto3.default.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
};
var vaultTokenOf = (req) => req.headers["x-vault-token"] || String(req.query.vt || "");
async function vaultGuard(req, res, driveId, fileId) {
  const set = await vaultSet(req.user.id);
  if (!set.has(vaultKey(driveId, fileId))) return true;
  if (validVaultToken(req.user.id, vaultTokenOf(req))) return true;
  res.status(423).json({ error: "This item is in your Private Vault. Unlock the vault to open it.", code: "VAULT_LOCKED" });
  return false;
}
router2.get("/vault/status", requireAuth, async (req, res) => {
  const doc = await db.collection("vaultSettings").doc(req.user.id).get();
  const items = await vaultSet(req.user.id);
  res.json({ hasPassword: doc.exists && !!doc.data()?.pwHash, itemCount: items.size, unlocked: validVaultToken(req.user.id, vaultTokenOf(req)) });
});
router2.post("/vault/setup", requireAuth, rateLimit({ windowMs: 36e5, max: 20 }), async (req, res) => {
  const password = String(req.body?.password || "");
  if (password.length < 4 || password.length > 100) return res.status(400).json({ error: "Vault password must be at least 4 characters." });
  const ref = db.collection("vaultSettings").doc(req.user.id);
  const existing = await ref.get();
  if (existing.exists && existing.data()?.pwHash) return res.status(409).json({ error: "Vault password is already set. Unlock the vault to change it." });
  await ref.set({ pwHash: await import_bcryptjs2.default.hash(password, 10), createdAt: (/* @__PURE__ */ new Date()).toISOString() });
  res.json({ success: true, token: signVaultToken(req.user.id) });
});
router2.post("/vault/unlock", requireAuth, rateLimit({ windowMs: 9e5, max: 30 }), async (req, res) => {
  const doc = await db.collection("vaultSettings").doc(req.user.id).get();
  if (!doc.exists || !doc.data()?.pwHash) return res.status(404).json({ error: "No vault password set yet." });
  const ok = await import_bcryptjs2.default.compare(String(req.body?.password || ""), doc.data().pwHash);
  if (!ok) return res.status(401).json({ error: "Wrong vault password." });
  res.json({ success: true, token: signVaultToken(req.user.id) });
});
router2.post("/vault/change-password", requireAuth, rateLimit({ windowMs: 36e5, max: 20 }), async (req, res) => {
  if (!validVaultToken(req.user.id, vaultTokenOf(req))) return res.status(423).json({ error: "Unlock the vault first.", code: "VAULT_LOCKED" });
  const password = String(req.body?.password || "");
  if (password.length < 4 || password.length > 100) return res.status(400).json({ error: "Vault password must be at least 4 characters." });
  await db.collection("vaultSettings").doc(req.user.id).set({ pwHash: await import_bcryptjs2.default.hash(password, 10), updatedAt: (/* @__PURE__ */ new Date()).toISOString() }, { merge: true });
  res.json({ success: true, token: signVaultToken(req.user.id) });
});
router2.get("/vault/items", requireAuth, async (req, res) => {
  if (!validVaultToken(req.user.id, vaultTokenOf(req))) return res.status(423).json({ error: "Unlock the vault first.", code: "VAULT_LOCKED" });
  const snap = await db.collection("vaultItems").where("user_id", "==", req.user.id).get();
  const items = snap.docs.map((d) => {
    const x = d.data();
    return { driveId: x.driveId, id: x.fileId, name: x.name, mimeType: x.mimeType, size: x.size, modifiedTime: x.modifiedTime, thumbnailLink: x.thumbnailLink, webViewLink: x.webViewLink, driveName: x.driveName, addedAt: x.addedAt };
  }).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  res.json({ items });
});
router2.post("/vault/items", requireAuth, async (req, res) => {
  const { driveId, fileId, name, mimeType, size, modifiedTime, thumbnailLink, webViewLink, driveName } = req.body || {};
  if (typeof driveId !== "string" || !validDriveId(fileId)) return res.status(400).json({ error: "Invalid file" });
  const settings = await db.collection("vaultSettings").doc(req.user.id).get();
  if (!settings.exists || !settings.data()?.pwHash) return res.status(409).json({ error: "Set a vault password first.", code: "VAULT_NO_PASSWORD" });
  const driveDoc = await db.collection("drives").doc(driveId).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  await db.collection("vaultItems").doc(`${req.user.id}_${driveId}_${fileId}`).set({
    user_id: req.user.id,
    driveId,
    fileId,
    name: String(name || "Untitled").slice(0, 300),
    mimeType: String(mimeType || ""),
    size: String(size || ""),
    modifiedTime: String(modifiedTime || ""),
    thumbnailLink: String(thumbnailLink || ""),
    webViewLink: String(webViewLink || ""),
    driveName: String(driveName || driveDoc.data().name || ""),
    addedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json({ success: true });
});
router2.delete("/vault/items/:driveId/:fileId", requireAuth, async (req, res) => {
  if (!validVaultToken(req.user.id, vaultTokenOf(req))) return res.status(423).json({ error: "Unlock the vault first.", code: "VAULT_LOCKED" });
  await db.collection("vaultItems").doc(`${req.user.id}_${req.params.driveId}_${req.params.fileId}`).delete();
  res.json({ success: true });
});
router2.post("/:id/upload/session", requireAuth, async (req, res) => {
  let driveDoc;
  try {
    const { id } = req.params;
    const { name, mimeType, parentId, size } = req.body;
    if (typeof name !== "string" || !name.trim() || name.length > 255 || typeof mimeType !== "string" || !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType) || parentId && !validDriveId(parentId) || size !== void 0 && (!Number.isFinite(Number(size)) || Number(size) < 0 || Number(size) > 5 * 1024 ** 4)) {
      return res.status(400).json({ error: "Invalid upload details" });
    }
    driveDoc = await db.collection("drives").doc(id).get();
    if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
    const driveRecord = driveDoc.data();
    if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const { token } = await oauth2Client.getAccessToken();
    if (!token) throw new Error("invalid_grant: no access token");
    const headers = {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Length": String(size ?? 0),
      "X-Upload-Content-Type": mimeType
    };
    if (req.headers.origin) headers["Origin"] = req.headers.origin;
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name,
        parents: parentId && parentId !== "root" ? [parentId] : []
      })
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("Failed to create upload session:", errorText);
      if (response.status === 401) {
        return res.status(401).json({ error: "Google Drive access expired. Please reconnect this drive.", code: "REAUTH_REQUIRED", driveId: driveDoc.id });
      }
      return res.status(response.status).json({ error: "Failed to create upload session" });
    }
    const uploadUrl = response.headers.get("location");
    if (!uploadUrl) {
      return res.status(500).json({ error: "No upload URL returned from Google" });
    }
    res.json({ uploadUrl });
  } catch (err) {
    await sendDriveError(res, err, driveDoc, "Failed to create upload session");
  }
});
var geminiKey = () => process.env.GEMINI_API_KEY || "";
var geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
async function aiEnabledFor(userId) {
  try {
    const u = await db.collection("users").doc(userId).get();
    return u.exists && u.data()?.preferences?.aiEnabled === true;
  } catch {
    return false;
  }
}
router2.get("/ai/status", requireAuth, async (req, res) => {
  const now = /* @__PURE__ */ new Date();
  const hourKey = now.toISOString().slice(0, 13), dayKey = now.toISOString().slice(0, 10);
  let usedHour = 0, usedToday = 0, totalTagged = 0;
  try {
    const u = await db.collection("aiUsage").doc(req.user.id).get();
    const d = u.exists ? u.data() : {};
    usedHour = d.hourKey === hourKey ? Number(d.hourCount || 0) : 0;
    usedToday = d.dayKey === dayKey ? Number(d.dayCount || 0) : 0;
    const idx = await db.collection("aiFileIndex").where("user_id", "==", req.user.id).get();
    totalTagged = idx.size;
  } catch {
  }
  const reset = new Date(now);
  reset.setUTCMinutes(0, 0, 0);
  reset.setUTCHours(reset.getUTCHours() + 1);
  res.json({
    configured: !!geminiKey(),
    enabled: await aiEnabledFor(req.user.id),
    model: geminiModel(),
    usage: { usedHour, limitHour: 60, remainingHour: Math.max(0, 60 - usedHour), usedToday, totalTagged, resetAt: reset.toISOString() }
  });
});
router2.get("/ai/index", requireAuth, async (req, res) => {
  try {
    const idx = await db.collection("aiFileIndex").where("user_id", "==", req.user.id).get();
    res.json({ items: idx.docs.map((d) => {
      const x = d.data();
      return { driveId: x.driveId, fileId: x.fileId, name: x.name, tags: x.tags || [], caption: x.caption || "" };
    }) });
  } catch {
    res.json({ items: [] });
  }
});
router2.get("/ai/indexed", requireAuth, async (req, res) => {
  try {
    const idx = await db.collection("aiFileIndex").where("user_id", "==", req.user.id).get();
    res.json({ indexed: idx.docs.map((d) => {
      const x = d.data();
      return `${x.driveId}_${x.fileId}`;
    }) });
  } catch {
    res.json({ indexed: [] });
  }
});
router2.post("/ai/analyze", requireAuth, rateLimit({ windowMs: 36e5, max: 60 }), async (req, res) => {
  const { driveId, fileId, name, mimeType, size, imageBase64 } = req.body || {};
  if (!validDriveId(driveId) || !validDriveId(fileId) || typeof imageBase64 !== "string" || imageBase64.length > 9e5)
    return res.status(400).json({ error: "Invalid analyze request" });
  if (!geminiKey()) return res.status(503).json({ error: "AI is not set up yet \u2014 add GEMINI_API_KEY." });
  if (!await aiEnabledFor(req.user.id)) return res.status(403).json({ error: "AI is off \u2014 turn on AI photo search in Profile." });
  const driveDoc = await db.collection("drives").doc(driveId).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const model = geminiModel();
    const prompt = 'Describe this image for a personal photo library search index. Reply ONLY with JSON: {"tags":["8-12 short lowercase tags in English and Hinglish, e.g. beach, samundar, family, shaadi, document, bill"],"caption":"one short sentence describing the image","ocrText":"all readable text in the image, empty string if none"}';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey() },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: imageBase64 } }] }], generationConfig: { responseMimeType: "application/json" } })
    });
    if (!r.ok) {
      const detail = await r.json().catch(() => null);
      const gmsg = String(detail?.error?.message || "").replace(/AIza[\w-]+/g, "[key]").slice(0, 220);
      console.error("Gemini error", r.status, model, gmsg);
      const hint = r.status === 404 ? "The AI model is outdated \u2014 the app needs an update." : r.status === 400 && /api key/i.test(gmsg) ? "GEMINI_API_KEY is incorrect \u2014 add the correct key in Vercel and redeploy." : r.status === 403 ? "Gemini free tier is unavailable for this project or the key is restricted \u2014 check the project and key in AI Studio." : r.status === 429 ? "Gemini free limit reached \u2014 please try again later." : "No response from the AI service. Please try again later.";
      return res.status(502).json({ error: hint, code: "GEMINI_" + r.status, model, detail: gmsg || void 0 });
    }
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "{}";
    let parsed = {};
    try {
      parsed = JSON.parse(text);
    } catch {
    }
    const ai = {
      tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 15).map((s) => String(s).toLowerCase().slice(0, 40)) : [],
      caption: String(parsed.caption || "").slice(0, 300),
      ocrText: String(parsed.ocrText || "").slice(0, 4e3)
    };
    await db.collection("aiFileIndex").doc(`${req.user.id}_${driveId}_${fileId}`).set({
      user_id: req.user.id,
      driveId,
      fileId,
      name: String(name || "").slice(0, 300),
      mimeType: String(mimeType || ""),
      size: String(size || ""),
      driveName: driveDoc.data().name || "Google Drive",
      ...ai,
      analyzedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    try {
      const now = /* @__PURE__ */ new Date(), hourKey = now.toISOString().slice(0, 13), dayKey = now.toISOString().slice(0, 10);
      const ref = db.collection("aiUsage").doc(req.user.id);
      const cur = (await ref.get()).data() || {};
      await ref.set({
        hourKey,
        dayKey,
        hourCount: cur.hourKey === hourKey ? Number(cur.hourCount || 0) + 1 : 1,
        dayCount: cur.dayKey === dayKey ? Number(cur.dayCount || 0) + 1 : 1
      }, { merge: true });
    } catch {
    }
    res.json({ ai });
  } catch (err) {
    console.error("AI analyze error:", err);
    res.status(500).json({ error: "AI analysis failed" });
  }
});
router2.get("/search/all", requireAuth, async (req, res) => {
  const query = req.query.q;
  if (!query) return res.json({ results: [] });
  const drivesSnapshot = await db.collection("drives").where("user_id", "==", req.user.id).where("provider", "==", "google").get();
  let allResults = [];
  try {
    const words = String(query).toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const idx = await db.collection("aiFileIndex").where("user_id", "==", req.user.id).get();
    for (const doc of idx.docs) {
      const d = doc.data();
      const hay = `${d.name} ${(d.tags || []).join(" ")} ${d.caption || ""} ${d.ocrText || ""}`.toLowerCase();
      if (words.length && words.every((w) => hay.includes(w)))
        allResults.push({ id: d.fileId, name: d.name, mimeType: d.mimeType, driveId: d.driveId, driveName: d.driveName, aiTags: d.tags, aiCaption: d.caption, webViewLink: `https://drive.google.com/file/d/${d.fileId}/view` });
    }
  } catch (err) {
    console.error("AI index search failed", err);
  }
  let hasMore = false;
  for (const doc of drivesSnapshot.docs) {
    const driveRecord = doc.data();
    try {
      const oauth2Client = getDriveAuth(req, doc, driveRecord);
      const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
      const pageSize = Math.min(50, Math.max(10, parseInt(String(req.query.limit || "25"), 10) || 25));
      const response = await drive.files.list({
        q: `name contains '${String(query).slice(0, 200).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' and trashed = false`,
        fields: "files(id, name, mimeType, size, modifiedTime, webViewLink)",
        pageSize
      });
      if ((response.data.files || []).length >= pageSize) hasMore = true;
      const files = (response.data.files || []).filter((f) => !allResults.some((r) => r.id === f.id)).map((f) => ({ ...f, driveName: driveRecord.name, driveId: driveRecord.id || doc.id }));
      allResults = [...allResults, ...files];
    } catch (err) {
      console.error(`Search failed for drive ${driveRecord.id}`, err);
      if (isInvalidGrant(err)) await doc.ref.update({ status: "error" }).catch(() => {
      });
    }
  }
  if (!validVaultToken(req.user.id, vaultTokenOf(req))) {
    const hidden = await vaultSet(req.user.id);
    allResults = allResults.filter((r) => !hidden.has(vaultKey(r.driveId, r.id)));
  }
  res.json({ results: allResults, total: allResults.length, hasMore });
});
var allModeCache = /* @__PURE__ */ new Map();
router2.get("/all/:mode", requireAuth, async (req, res) => {
  const { mode } = req.params;
  const cacheKey = `${req.user.id}:${mode}`;
  const limit = Math.min(2e4, Math.max(0, parseInt(String(req.query.limit || "0"), 10) || 0));
  if (req.query.fresh !== "1") {
    const hit = allModeCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 45e3) {
      res.setHeader("Cache-Control", "private, max-age=30");
      return res.json({ files: limit ? hit.files.slice(0, limit) : hit.files, cached: true });
    }
  }
  const drivesSnapshot = await db.collection("drives").where("user_id", "==", req.user.id).where("provider", "==", "google").get();
  try {
    const promises = drivesSnapshot.docs.map(async (doc) => {
      const driveRecord = doc.data();
      try {
        const oauth2Client = getDriveAuth(req, doc, driveRecord);
        const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
        let q = "";
        let orderBy = "";
        switch (mode) {
          case "recent":
            q = "trashed = false";
            orderBy = "modifiedTime desc";
            break;
          case "starred":
            q = "starred = true and trashed = false";
            orderBy = "modifiedTime desc";
            break;
          case "trash":
            q = "trashed = true";
            orderBy = "modifiedTime desc";
            break;
          case "shared":
            q = "sharedWithMe = true and trashed = false";
            orderBy = "sharedWithMeTime desc";
            break;
          case "all":
            q = "trashed = false";
            orderBy = "modifiedTime desc";
            break;
          default:
            return [];
        }
        const out = [];
        let pageToken;
        do {
          const response = await drive.files.list({
            q,
            orderBy,
            pageToken,
            fields: "nextPageToken, files(id, name, mimeType, size, modifiedTime, trashedTime, thumbnailLink, webViewLink, owners, md5Checksum)",
            pageSize: 1e3
          });
          out.push(...response.data.files || []);
          pageToken = response.data.nextPageToken || void 0;
        } while (pageToken && out.length < 2e4);
        return out.map((f) => ({ ...f, driveName: driveRecord.name, driveId: driveRecord.id || doc.id }));
      } catch (err) {
        console.error(`Query failed for drive ${driveRecord.id}`, err);
        if (isInvalidGrant(err)) await doc.ref.update({ status: "error" }).catch(() => {
        });
        return [];
      }
    });
    const resultsArray = await Promise.all(promises);
    let allFiles = resultsArray.flat();
    if (!validVaultToken(req.user.id, vaultTokenOf(req))) {
      const hidden = await vaultSet(req.user.id);
      if (hidden.size) allFiles = allFiles.filter((f) => !hidden.has(vaultKey(f.driveId, f.id)));
    }
    allFiles.sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());
    allModeCache.set(cacheKey, { at: Date.now(), files: allFiles });
    res.setHeader("Cache-Control", "private, max-age=30");
    res.json({ files: limit ? allFiles.slice(0, limit) : allFiles });
  } catch (err) {
    console.error("Cross-drive query error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
router2.get("/analytics/duplicates", requireAuth, async (_req, res) => {
  res.json({ duplicates: [] });
});
router2.post("/:id/upload", requireAuth, upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  const { folderId = "root" } = req.body;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const bufferStream = new import_stream.Readable();
    bufferStream.push(req.file.buffer);
    bufferStream.push(null);
    const fileMetadata = { name: req.file.originalname, parents: [folderId] };
    const media = { mimeType: req.file.mimetype, body: bufferStream };
    const response = await drive.files.create({
      requestBody: fileMetadata,
      media,
      fields: "id, name, mimeType, size, modifiedTime, thumbnailLink, webViewLink"
    });
    res.json({ success: true, file: response.data });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Upload failed");
  }
});
router2.delete("/:id/files/:fileId", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    if (req.query.permanent === "1") {
      await drive.files.delete({ fileId: req.params.fileId });
      await db.collection("vaultItems").doc(`${req.user.id}_${req.params.id}_${req.params.fileId}`).delete().catch(() => {
      });
      return res.json({ success: true, permanent: true });
    }
    await drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: true } });
    res.json({ success: true, trashed: true });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to delete file");
  }
});
router2.post("/:id/files/batch-delete", requireAuth, async (req, res) => {
  const permanent = req.body?.permanent === true;
  const fileIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds.filter((x) => typeof x === "string" && x).slice(0, 100) : [];
  if (!fileIds.length) return res.status(400).json({ error: "fileIds required" });
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const drive = import_googleapis.google.drive({ version: "v3", auth: getDriveAuth(req, driveDoc, driveRecord) });
    const deleted = [];
    const failed = [];
    const queue = [...fileIds];
    const isRetryable = (e) => {
      const code = e?.code || e?.response?.status;
      const reason = e?.errors?.[0]?.reason || "";
      return code === 429 || code >= 500 || reason === "rateLimitExceeded" || reason === "userRateLimitExceeded";
    };
    const worker = async () => {
      for (; ; ) {
        const fileId = queue.shift();
        if (!fileId) return;
        let ok = false;
        for (let attempt = 0; attempt < 4 && !ok; attempt++) {
          try {
            if (permanent) await drive.files.delete({ fileId });
            else await drive.files.update({ fileId, requestBody: { trashed: true } });
            ok = true;
          } catch (e) {
            if (e?.code === 404) {
              ok = true;
              break;
            }
            if (!isRetryable(e) || attempt === 3) break;
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt + Math.random() * 300));
          }
        }
        (ok ? deleted : failed).push(fileId);
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, fileIds.length) }, worker));
    if (permanent) await Promise.all(deleted.map((fid) => db.collection("vaultItems").doc(`${req.user.id}_${req.params.id}_${fid}`).delete().catch(() => {
    })));
    res.json({ success: true, deleted, failed, permanent });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to delete files");
  }
});
router2.delete("/:id/files/:fileId/permanent", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    await drive.files.delete({ fileId: req.params.fileId });
    res.json({ success: true });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to permanently delete file");
  }
});
router2.post("/:id/files/:fileId/restore", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const drive = import_googleapis.google.drive({ version: "v3", auth: getDriveAuth(req, driveDoc, driveDoc.data()) });
    await drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: false } });
    res.json({ success: true });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to restore file");
  }
});
router2.post("/:id/trash/empty", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const drive = import_googleapis.google.drive({ version: "v3", auth: getDriveAuth(req, driveDoc, driveDoc.data()) });
    await drive.files.emptyTrash();
    res.json({ success: true });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to empty trash");
  }
});
router2.patch("/:id/files/:fileId/rename", requireAuth, async (req, res) => {
  const { name } = req.body;
  if (typeof name !== "string" || !name.trim() || name.length > 255) return res.status(400).json({ error: "New name is required" });
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    await drive.files.update({ fileId: req.params.fileId, requestBody: { name } });
    res.json({ success: true });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to rename file");
  }
});
router2.patch("/:id/files/:fileId/star", requireAuth, async (req, res) => {
  const starred = req.body?.starred === true;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    await drive.files.update({ fileId: req.params.fileId, requestBody: { starred } });
    res.json({ success: true, starred });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to update star");
  }
});
async function ownedDrive(req, id) {
  const doc = await db.collection("drives").doc(id).get();
  if (!doc.exists || doc.data().user_id !== req.user.id) return null;
  return { doc, record: doc.data(), drive: import_googleapis.google.drive({ version: "v3", auth: getDriveAuth(req, doc, doc.data()) }) };
}
router2.get("/:id/files/:fileId/details", requireAuth, async (req, res) => {
  if (!await vaultGuard(req, res, req.params.id, req.params.fileId)) return;
  const src = await ownedDrive(req, req.params.id);
  if (!src) return res.status(404).json({ error: "Drive not found" });
  try {
    const r = await src.drive.files.get({ fileId: req.params.fileId, fields: "id,name,mimeType,size,createdTime,modifiedTime,starred,trashed,parents,webViewLink,owners(displayName,emailAddress),lastModifyingUser(displayName),md5Checksum,version,shared" });
    res.json({ file: r.data });
  } catch (error) {
    await sendDriveError(res, error, src.doc, "Failed to load details");
  }
});
router2.post("/:id/files/:fileId/copy", requireAuth, async (req, res) => {
  const { destDriveId, destFolderId = "root", move = false } = req.body || {};
  if (typeof destDriveId !== "string" || destFolderId !== "root" && !validDriveId(destFolderId)) return res.status(400).json({ error: "Invalid destination" });
  const src = await ownedDrive(req, req.params.id);
  const dst = await ownedDrive(req, destDriveId);
  if (!src || !dst) return res.status(404).json({ error: "Drive not found" });
  try {
    const meta = (await src.drive.files.get({ fileId: req.params.fileId, fields: "id,name,mimeType,parents,size" })).data;
    if (meta.mimeType === "application/vnd.google-apps.folder") return res.status(400).json({ error: "Folders cannot be copied or moved yet \u2014 open the folder and select its files." });
    let created;
    if (destDriveId === req.params.id && !move) {
      created = (await src.drive.files.copy({ fileId: req.params.fileId, requestBody: { name: meta.name, parents: [destFolderId] }, fields: "id,name" })).data;
    } else if (destDriveId === req.params.id && move) {
      const prev = (meta.parents || []).join(",");
      created = (await src.drive.files.update({ fileId: req.params.fileId, addParents: destFolderId, removeParents: prev || void 0, fields: "id,name,parents" })).data;
    } else {
      if (Number(meta.size || 0) > 500 * 1024 * 1024) return res.status(400).json({ error: "Cross-drive copy is limited to 500 MB per file." });
      const dl = await src.drive.files.get({ fileId: req.params.fileId, alt: "media" }, { responseType: "stream" });
      created = (await dst.drive.files.create({ requestBody: { name: meta.name, parents: [destFolderId] }, media: { mimeType: meta.mimeType || "application/octet-stream", body: dl.data }, fields: "id,name" })).data;
      if (move) await src.drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: true } });
    }
    res.json({ success: true, file: created, moved: !!move });
  } catch (error) {
    await sendDriveError(res, error, src.doc, move ? "Failed to move file" : "Failed to copy file");
  }
});
router2.post("/:id/folders", requireAuth, async (req, res) => {
  const { name, parentId = "root" } = req.body;
  if (typeof name !== "string" || !name.trim() || name.length > 255 || !validDriveId(parentId)) return res.status(400).json({ error: "Folder name is required" });
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const response = await drive.files.create({
      requestBody: { name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] },
      fields: "id, name, mimeType, modifiedTime"
    });
    res.json({ success: true, folder: response.data });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to create folder");
  }
});
router2.get("/:id/files/:fileId/download", requireAuth, async (req, res) => {
  if (!await vaultGuard(req, res, req.params.id, req.params.fileId)) return;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const file = await drive.files.get({ fileId: req.params.fileId, fields: "name, mimeType" });
    if (file.data.mimeType?.includes("application/vnd.google-apps.")) {
      return res.status(400).json({ error: "Cannot directly download Google Workspace documents. Please open them in Drive." });
    }
    res.setHeader("Content-Disposition", contentDisposition(file.data.name || "file"));
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const response = await drive.files.get({ fileId: req.params.fileId, alt: "media" }, { responseType: "stream" });
    response.data.on("end", () => {
    }).on("error", (err) => {
      console.error("Error downloading file:", err);
      if (!res.headersSent) res.status(500).end();
    }).pipe(res);
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to download file");
  }
});
router2.get("/:id/files/:fileId/stream", requireAuth, async (req, res) => {
  if (!await vaultGuard(req, res, req.params.id, req.params.fileId)) return;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const file = await drive.files.get({ fileId: req.params.fileId, fields: "name, mimeType, size" });
    if (file.data.mimeType?.includes("application/vnd.google-apps.")) {
      return res.status(400).json({ error: "Cannot stream Google Workspace documents." });
    }
    const mime = file.data.mimeType || "application/octet-stream";
    const safeInline = /^(image\/(?!svg\+xml)|video\/|audio\/)/.test(mime) || mime === "application/pdf";
    res.setHeader("Content-Type", safeInline ? mime : "application/octet-stream");
    res.setHeader("Content-Disposition", contentDisposition(file.data.name || "file", safeInline));
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Accept-Ranges", "bytes");
    if (!req.headers.range && file.data.size) res.setHeader("Content-Length", String(file.data.size));
    const range = req.headers.range;
    const response = await drive.files.get(
      { fileId: req.params.fileId, alt: "media" },
      { responseType: "stream", headers: range ? { Range: range } : {} }
    );
    const googleStatus = response.status || 200;
    res.status(googleStatus);
    const passthroughHeaders = ["content-range", "content-length", "accept-ranges"];
    for (const h of passthroughHeaders) {
      const value = response.headers?.[h];
      if (value) res.setHeader(h, value);
    }
    response.data.on("error", (err) => {
      console.error("Error streaming file:", err);
      if (!res.headersSent) res.status(500).end();
    }).pipe(res);
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to stream file");
  }
});
router2.get("/:id/files/:fileId/thumbnail", requireAuth, async (req, res) => {
  if (!await vaultGuard(req, res, req.params.id, req.params.fileId)) return;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const file = await drive.files.get({ fileId: req.params.fileId, fields: "thumbnailLink,mimeType,modifiedTime,size" });
    const link = file.data.thumbnailLink;
    if (!link) return res.status(404).json({ error: "No thumbnail available" });
    const size = Math.min(2048, Math.max(64, parseInt(String(req.query.size || "400"), 10) || 400));
    let parsed;
    try {
      parsed = new URL(link);
    } catch {
      return res.status(502).json({ error: "Invalid thumbnail link" });
    }
    if (parsed.protocol !== "https:" || !/(^|\.)googleusercontent\.com$/.test(parsed.hostname)) return res.status(502).json({ error: "Invalid thumbnail host" });
    const url = link.replace(/=s\d+(-c)?$/, `=s${size}`);
    const headers = await oauth2Client.getRequestHeaders(url);
    const upstream = await fetch(url, { headers });
    if (!upstream.ok) return res.status(502).json({ error: "Thumbnail fetch failed" });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const ct = upstream.headers.get("content-type") || "image/jpeg";
    if (!ct.startsWith("image/") || buf.length > 10 * 1024 * 1024) return res.status(502).json({ error: "Invalid thumbnail" });
    const etag = `"thumb-${req.params.fileId}-${size}-${file.data.modifiedTime || ""}-${file.data.size || ""}"`;
    res.setHeader("ETag", etag);
    res.setHeader("Content-Type", ct);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=604800, stale-while-revalidate=86400");
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.setHeader("Content-Length", String(buf.length));
    res.send(buf);
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to load thumbnail");
  }
});
var CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c;
  }
  return t;
})();
var crc32 = (buf) => {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = c >>> 8 ^ CRC_TABLE[(c ^ buf[i]) & 255];
  return (c ^ -1) >>> 0;
};
var hashPw = (pw, salt) => import_crypto3.default.createHash("sha256").update(salt + ":" + pw).digest("hex");
router2.post("/:id/files/:fileId/share", requireAuth, async (req, res) => {
  if (!validDriveId(req.params.fileId)) return res.status(400).json({ error: "Invalid file" });
  if (!await vaultGuard(req, res, req.params.id, req.params.fileId)) return;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  const days = Math.min(365, Math.max(1, parseInt(String(req.body?.days || 7), 10) || 7));
  const password = typeof req.body?.password === "string" && req.body.password ? String(req.body.password).slice(0, 100) : "";
  const token = import_crypto3.default.randomBytes(24).toString("base64url");
  const salt = import_crypto3.default.randomBytes(8).toString("hex");
  await db.collection("shareLinks").doc(sha256(token)).set({
    user_id: req.user.id,
    driveId: req.params.id,
    fileId: req.params.fileId,
    name: String(req.body?.name || "Shared file").slice(0, 300),
    expiresAt: new Date(Date.now() + days * 864e5).toISOString(),
    pwHash: password ? hashPw(password, salt) : "",
    salt,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json({ url: `${APP_URL}/s/${token}`, expiresInDays: days });
});
async function loadShare(req, res) {
  const doc = await db.collection("shareLinks").doc(sha256(String(req.params.token || ""))).get();
  if (!doc.exists) {
    res.status(404).json({ error: "Link not found or no longer active" });
    return null;
  }
  const sh = doc.data();
  if (new Date(sh.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: "This link has expired" });
    return null;
  }
  if (sh.pwHash) {
    const pw = typeof req.body?.password === "string" ? req.body.password : "";
    const given = Buffer.from(hashPw(pw, sh.salt));
    const expected = Buffer.from(String(sh.pwHash));
    const ok = !!pw && given.length === expected.length && import_crypto3.default.timingSafeEqual(given, expected);
    if (!ok) {
      res.status(401).json({ error: "Password required", needsPassword: true });
      return null;
    }
  }
  return sh;
}
var sharePreviewToken = (token) => {
  const exp = Date.now() + 36e5;
  const sig = import_crypto3.default.createHmac("sha256", JWT_SECRET).update(`share-preview:${sha256(token)}:${exp}`).digest("base64url");
  return `${exp}.${sig}`;
};
var validSharePreviewToken = (token, pt) => {
  const [exp, sig] = String(pt || "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = import_crypto3.default.createHmac("sha256", JWT_SECRET).update(`share-preview:${sha256(token)}:${exp}`).digest("base64url");
  return sig.length === expected.length && import_crypto3.default.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
};
async function shareDrive(sh) {
  const driveDoc = await db.collection("drives").doc(sh.driveId).get();
  if (!driveDoc.exists) return null;
  return import_googleapis.google.drive({ version: "v3", auth: getDriveAuth({}, driveDoc, driveDoc.data()) });
}
async function resolveSharedFile(drive, sh, requestedId) {
  const meta = await drive.files.get({ fileId: sh.fileId, fields: "id,name,mimeType,size,modifiedTime,thumbnailLink" });
  const isFolder = meta.data.mimeType === "application/vnd.google-apps.folder";
  if (!requestedId || requestedId === sh.fileId) return { meta: meta.data, isFolder };
  if (!validDriveId(requestedId)) return null;
  if (!isFolder) return null;
  const child = await drive.files.get({ fileId: requestedId, fields: "id,name,mimeType,size,modifiedTime,thumbnailLink,parents" });
  if (!(child.data.parents || []).includes(sh.fileId)) return null;
  return { meta: child.data, isFolder: false };
}
router2.post("/share/:token", rateLimit({ windowMs: 6e5, max: 60 }), async (req, res) => {
  const sh = await loadShare(req, res);
  if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: "Drive not found" });
    const resolved = await resolveSharedFile(drive, sh);
    if (!resolved) return res.status(404).json({ error: "File not found" });
    const { meta, isFolder } = resolved;
    let files = [];
    if (isFolder) {
      const list = await drive.files.list({
        q: `'${sh.fileId}' in parents and trashed = false`,
        fields: "files(id,name,mimeType,size,modifiedTime,thumbnailLink)",
        pageSize: 200,
        orderBy: "folder,name"
      });
      files = (list.data.files || []).map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: Number(f.size || 0),
        modifiedTime: f.modifiedTime,
        isFolder: f.mimeType === "application/vnd.google-apps.folder",
        hasThumbnail: !!f.thumbnailLink
      }));
    }
    res.json({
      name: meta.name || sh.name,
      expiresAt: sh.expiresAt,
      isFolder,
      mimeType: meta.mimeType,
      size: Number(meta.size || 0),
      modifiedTime: meta.modifiedTime,
      hasThumbnail: !!meta.thumbnailLink,
      files,
      previewToken: sharePreviewToken(String(req.params.token))
    });
  } catch (e) {
    console.error("share meta", e);
    res.status(500).json({ error: "Could not open this link" });
  }
});
async function loadShareForPreview(req, res) {
  const doc = await db.collection("shareLinks").doc(sha256(String(req.params.token || ""))).get();
  if (!doc.exists) {
    res.status(404).json({ error: "Link not found or no longer active" });
    return null;
  }
  const sh = doc.data();
  if (new Date(sh.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: "This link has expired" });
    return null;
  }
  if (sh.pwHash && !validSharePreviewToken(String(req.params.token), String(req.query.pt || ""))) {
    res.status(401).json({ error: "Password required", needsPassword: true });
    return null;
  }
  return sh;
}
router2.get("/share/:token/preview", rateLimit({ windowMs: 6e5, max: 300 }), async (req, res) => {
  const sh = await loadShareForPreview(req, res);
  if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: "Drive not found" });
    const resolved = await resolveSharedFile(drive, sh, String(req.query.f || "") || void 0);
    if (!resolved || resolved.isFolder) return res.status(404).json({ error: "File not found" });
    const mime = resolved.meta.mimeType || "application/octet-stream";
    if (mime.includes("application/vnd.google-apps.")) return res.status(400).json({ error: "Preview is not available for this file type" });
    const safeInline = /^(image\/(?!svg\+xml)|video\/|audio\/|text\/plain)/.test(mime) || mime === "application/pdf";
    res.setHeader("Content-Type", safeInline ? mime : "application/octet-stream");
    res.setHeader("Content-Disposition", contentDisposition(resolved.meta.name || sh.name, safeInline));
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");
    const range = req.headers.range;
    const r = await drive.files.get(
      { fileId: resolved.meta.id, alt: "media" },
      { responseType: "stream", headers: range ? { Range: range } : {} }
    );
    res.status(r.status || 200);
    for (const h of ["content-range", "content-length", "accept-ranges"]) {
      const v = r.headers?.[h];
      if (v) res.setHeader(h, v);
    }
    r.data.on("error", () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    }).pipe(res);
  } catch (e) {
    console.error("share preview", e);
    if (!res.headersSent) res.status(500).json({ error: "Preview failed" });
  }
});
router2.get("/share/:token/thumb", rateLimit({ windowMs: 6e5, max: 300 }), async (req, res) => {
  const sh = await loadShareForPreview(req, res);
  if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: "Drive not found" });
    const resolved = await resolveSharedFile(drive, sh, String(req.query.f || "") || void 0);
    const link = resolved?.meta?.thumbnailLink;
    if (!link) return res.status(404).json({ error: "No thumbnail available" });
    const size = Math.min(1024, Math.max(64, parseInt(String(req.query.size || "400"), 10) || 400));
    const url = String(link).replace(/=s\d+(-c)?$/, `=s${size}`);
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !/(^|\.)googleusercontent\.com$/.test(parsed.hostname)) return res.status(502).json({ error: "Invalid thumbnail host" });
    const upstream = await fetch(url);
    if (!upstream.ok) return res.status(502).json({ error: "Thumbnail fetch failed" });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Length", String(buf.length));
    res.send(buf);
  } catch (e) {
    console.error("share thumb", e);
    if (!res.headersSent) res.status(500).json({ error: "Thumbnail failed" });
  }
});
router2.post("/share/:token/download", rateLimit({ windowMs: 6e5, max: 60 }), async (req, res) => {
  const sh = await loadShare(req, res);
  if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: "Drive not found" });
    const resolved = await resolveSharedFile(drive, sh, String(req.body?.fileId || "") || void 0);
    if (!resolved) return res.status(404).json({ error: "File not found" });
    if (resolved.isFolder) {
      const list = await drive.files.list({ q: `'${sh.fileId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`, fields: "files(id,name,size,mimeType)", pageSize: 200 });
      const files = (list.data.files || []).filter((f) => !String(f.mimeType).includes("google-apps")).slice(0, 200);
      const total = files.reduce((a, f) => a + Number(f.size || 0), 0);
      if (!files.length) return res.status(404).json({ error: "Folder is empty" });
      if (total > 500 * 1024 * 1024) return res.status(413).json({ error: "Folder is larger than 500 MB \u2014 download files one by one" });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", contentDisposition(`${resolved.meta.name || "folder"}.zip`));
      const central = [];
      let offset = 0;
      for (const f of files) {
        const r2 = await drive.files.get({ fileId: f.id, alt: "media" }, { responseType: "arraybuffer" });
        const data = Buffer.from(r2.data);
        const name = Buffer.from(String(f.name || "file").replace(/[\\/:*?"<>|]/g, "_"));
        const crc = crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(67324752, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(2048, 6);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        res.write(local);
        res.write(name);
        res.write(data);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(33639248, 0);
        cen.writeUInt16LE(20, 4);
        cen.writeUInt16LE(20, 6);
        cen.writeUInt16LE(2048, 8);
        cen.writeUInt32LE(crc, 16);
        cen.writeUInt32LE(data.length, 20);
        cen.writeUInt32LE(data.length, 24);
        cen.writeUInt16LE(name.length, 28);
        cen.writeUInt32LE(offset, 42);
        central.push(cen, name);
        offset += 30 + name.length + data.length;
      }
      const cenBuf = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(101010256, 0);
      end.writeUInt16LE(files.length, 8);
      end.writeUInt16LE(files.length, 10);
      end.writeUInt32LE(cenBuf.length, 12);
      end.writeUInt32LE(offset, 16);
      res.write(cenBuf);
      res.end(end);
      return;
    }
    res.setHeader("Content-Type", resolved.meta.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", contentDisposition(resolved.meta.name || sh.name));
    if (Number(resolved.meta.size) > 0) res.setHeader("Content-Length", String(Number(resolved.meta.size)));
    const r = await drive.files.get({ fileId: resolved.meta.id, alt: "media" }, { responseType: "stream" });
    r.data.on("error", () => {
      if (!res.headersSent) res.status(500).end();
    }).pipe(res);
  } catch (e) {
    console.error("share download", e);
    if (!res.headersSent) res.status(500).json({ error: "Download failed" });
  }
});
router2.get("/:id/folders/:folderId/zip", requireAuth, async (req, res) => {
  if (!validDriveId(req.params.folderId)) return res.status(400).json({ error: "Invalid folder" });
  if (!await vaultGuard(req, res, req.params.id, req.params.folderId)) return;
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists || driveDoc.data().user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  try {
    const drive = import_googleapis.google.drive({ version: "v3", auth: getDriveAuth(req, driveDoc, driveDoc.data()) });
    const list = await drive.files.list({ q: `'${req.params.folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`, fields: "files(id,name,size,mimeType)", pageSize: 200 });
    const files = (list.data.files || []).filter((f) => !String(f.mimeType).includes("google-apps")).slice(0, 200);
    const total = files.reduce((a, f) => a + Number(f.size || 0), 0);
    if (!files.length) return res.status(404).json({ error: "Folder is empty" });
    if (total > 500 * 1024 * 1024) return res.status(413).json({ error: "Folder is larger than 500 MB \u2014 download it in smaller parts" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", contentDisposition("folder.zip"));
    const central = [];
    let offset = 0;
    for (const f of files) {
      const r = await drive.files.get({ fileId: f.id, alt: "media" }, { responseType: "arraybuffer" });
      const data = Buffer.from(r.data);
      const name = Buffer.from(String(f.name || "file").replace(/[\\/:*?"<>|]/g, "_"));
      const crc = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(67324752, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(2048, 6);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      res.write(local);
      res.write(name);
      res.write(data);
      const cen = Buffer.alloc(46);
      cen.writeUInt32LE(33639248, 0);
      cen.writeUInt16LE(20, 4);
      cen.writeUInt16LE(20, 6);
      cen.writeUInt16LE(2048, 8);
      cen.writeUInt32LE(crc, 16);
      cen.writeUInt32LE(data.length, 20);
      cen.writeUInt32LE(data.length, 24);
      cen.writeUInt16LE(name.length, 28);
      cen.writeUInt32LE(offset, 42);
      central.push(cen, name);
      offset += 30 + name.length + data.length;
    }
    const cenBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(101010256, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(cenBuf.length, 12);
    end.writeUInt32LE(offset, 16);
    res.write(cenBuf);
    res.end(end);
  } catch (e) {
    console.error("zip", e);
    if (!res.headersSent) res.status(500).json({ error: "Could not create ZIP" });
    else res.end();
  }
});
router2.delete("/:id", requireAuth, async (req, res) => {
  try {
    const driveDoc = await db.collection("drives").doc(req.params.id).get();
    if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
    const driveRecord = driveDoc.data();
    if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
    await driveDoc.ref.delete();
    res.json({ success: true });
  } catch (error) {
    console.error("Error disconnecting drive:", error);
    res.status(500).json({ error: "Failed to disconnect drive" });
  }
});
router2.post("/:id/sync", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  let driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  if (driveRecord.provider !== "google") {
    return res.status(400).json({ error: "Unsupported provider" });
  }
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    const about = await drive.about.get({ fields: "storageQuota" });
    const quota = about.data.storageQuota;
    const totalSpace = parseInt(quota?.limit || "0", 10);
    const usedSpace = parseInt(quota?.usage || "0", 10);
    const updateData = {
      used_space: usedSpace,
      total_space: totalSpace,
      last_sync: (/* @__PURE__ */ new Date()).toISOString(),
      status: "healthy"
    };
    const newCredentials = oauth2Client.credentials;
    if (newCredentials.access_token) updateData.access_token = encryptToken(newCredentials.access_token);
    if (newCredentials.refresh_token) updateData.refresh_token = encryptToken(newCredentials.refresh_token);
    if (newCredentials.expiry_date) updateData.expires_at = new Date(newCredentials.expiry_date).toISOString();
    await driveDoc.ref.update(updateData);
    driveRecord = { ...driveRecord, ...updateData };
    res.json({ success: true, drive: sanitizeDrive(driveRecord, driveDoc.id) });
  } catch (error) {
    await driveDoc.ref.update({ status: "error" });
    if (isInvalidGrant(error)) return sendDriveError(res, error, driveDoc, "Failed to sync drive");
    console.error("Error syncing drive:", error);
    res.status(500).json({ error: "Failed to sync drive", status: "error" });
  }
});
router2.get("/:id/files", requireAuth, async (req, res) => {
  const driveDoc = await db.collection("drives").doc(req.params.id).get();
  if (!driveDoc.exists) return res.status(404).json({ error: "Drive not found" });
  const driveRecord = driveDoc.data();
  if (driveRecord.user_id !== req.user.id) return res.status(404).json({ error: "Drive not found" });
  const folderId = validDriveId(req.query.folderId || "root") ? String(req.query.folderId || "root") : "root";
  if (folderId !== "root" && !await vaultGuard(req, res, req.params.id, folderId)) return;
  const pageToken = typeof req.query.pageToken === "string" && req.query.pageToken.length < 500 ? req.query.pageToken : void 0;
  const sortBy = ["name", "date", "size", "type"].includes(String(req.query.sortBy)) ? String(req.query.sortBy) : "name";
  const sortDir = req.query.sortDir === "desc" ? "desc" : "asc";
  const filter = ["all", "images", "videos", "documents", "audio", "archives", "other"].includes(String(req.query.filter)) ? String(req.query.filter) : "all";
  if (driveRecord.provider !== "google") return res.status(400).json({ error: "Unsupported provider" });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = import_googleapis.google.drive({ version: "v3", auth: oauth2Client });
    let q = `'${folderId}' in parents and trashed = false`;
    if (filter === "images") q += ` and mimeType contains 'image/'`;
    else if (filter === "videos") q += ` and mimeType contains 'video/'`;
    else if (filter === "documents") q += ` and (mimeType contains 'application/vnd.google-apps.document' or mimeType contains 'application/pdf' or mimeType contains 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')`;
    else if (filter === "audio") q += ` and mimeType contains 'audio/'`;
    else if (filter === "archives") q += ` and (mimeType contains 'application/zip' or mimeType contains 'application/x-rar-compressed' or mimeType contains 'application/x-tar')`;
    else if (filter === "other") q += ` and not mimeType contains 'image/' and not mimeType contains 'video/' and not mimeType contains 'audio/' and not mimeType contains 'application/vnd.google-apps.folder'`;
    let orderBy = "folder,name";
    if (sortBy === "name") orderBy = `folder,name ${sortDir}`;
    if (sortBy === "date") orderBy = `folder,modifiedTime ${sortDir}`;
    if (sortBy === "size") orderBy = `folder,quotaBytesUsed ${sortDir}`;
    if (sortBy === "type") orderBy = `folder,mimeType ${sortDir},name asc`;
    const response = await drive.files.list({
      q,
      orderBy,
      pageSize: 50,
      pageToken,
      fields: "nextPageToken, files(id, name, mimeType, size, modifiedTime, iconLink, thumbnailLink, owners, parents, webViewLink, webContentLink)"
    });
    if (driveRecord.status === "error") await driveDoc.ref.update({ status: "healthy" });
    let listedFiles = response.data.files || [];
    if (!validVaultToken(req.user.id, vaultTokenOf(req))) {
      const hidden = await vaultSet(req.user.id);
      if (hidden.size) listedFiles = listedFiles.filter((f) => !hidden.has(vaultKey(req.params.id, f.id)));
    }
    res.json({
      files: listedFiles,
      nextPageToken: response.data.nextPageToken
    });
  } catch (error) {
    await sendDriveError(res, error, driveDoc, "Failed to list files");
  }
});
var drives_default = router2;

// api/index.ts
var app = (0, import_express3.default)();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(securityHeaders);
app.use(corsAndOriginCheck);
app.use(import_express3.default.json({ limit: "1mb" }));
app.use(import_express3.default.urlencoded({ extended: false, limit: "1mb" }));
app.use((0, import_cookie_parser.default)());
app.use("/api/auth", auth_default);
app.use("/api/drives", drives_default);
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
var index_default = app;
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
//# sourceMappingURL=index.js.map
