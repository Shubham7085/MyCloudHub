import multer from "multer";
import { Readable } from "stream";
import express from 'express';
import { google } from 'googleapis';
import { db } from './db.js';
import { requireAuth, verifySession, AuthRequest } from './authMiddleware.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { APP_URL, JWT_SECRET, encryptToken, decryptToken, encryptionEnabled, sha256, validDriveId, contentDisposition, rateLimit } from './security.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25*1024*1024, files: 1 } });

// 60s in-memory cache for drive docs: thumbnail/stream/upload-session
// routes each cost a Firestore read per file, which with 1000-file
// uploads and photo grids burns the free-tier daily read quota.
const driveDocCache = new Map<string, { at: number; doc: any }>();
async function getDriveDocCached(id: string): Promise<any> {
  const hit = driveDocCache.get(id);
  if (hit && Date.now() - hit.at < 60_000) return hit.doc;
  const doc = await db.collection('drives').doc(id).get();
  if (driveDocCache.size > 200) driveDocCache.clear();
  driveDocCache.set(id, { at: Date.now(), doc });
  return doc;
}

const sanitizeDrive=(d:any,id?:string)=>({id:d.id||id,provider:d.provider,provider_account_id:d.provider_account_id,email:d.email,name:d.name,avatar_url:d.avatar_url,used_space:d.used_space,total_space:d.total_space,status:d.status,last_sync:d.last_sync});

// Base URL handling for local vs cloud environment
const getBaseUrl = (_req: express.Request) => APP_URL;

const getOAuth2Client = (req: express.Request) => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${getBaseUrl(req)}/api/drives/google/callback`
  );
};


const isInvalidGrant = (error: any) => {
  const msg = String(error?.message || '');
  const code = error?.response?.data?.error || error?.code;
  return msg.includes('invalid_grant') || code === 'invalid_grant';
};

// Builds an OAuth client for a stored drive. Any refreshed token is saved back
// to Firestore automatically, so the next request does not use a stale token.
const getDriveAuth = (req: express.Request, driveDoc: any, driveRecord: any) => {
  const client = getOAuth2Client(req);
  client.setCredentials({
    access_token: decryptToken(driveRecord.access_token),
    refresh_token: decryptToken(driveRecord.refresh_token),
    expiry_date: driveRecord.expires_at ? new Date(driveRecord.expires_at).getTime() : undefined
  });
  client.on('tokens', (tokens) => {
    const update: any = {};
    if (tokens.access_token) update.access_token = encryptToken(tokens.access_token);
    if (tokens.refresh_token) update.refresh_token = encryptToken(tokens.refresh_token);
    if (tokens.expiry_date) update.expires_at = new Date(tokens.expiry_date).toISOString();
    if (Object.keys(update).length) {
      update.status = 'healthy';
      driveDoc.ref.update(update).catch((e: any) => console.error('Token save failed:', e));
    }
  });
  if (encryptionEnabled() && ((driveRecord.access_token && !String(driveRecord.access_token).startsWith('enc:v1:')) || (driveRecord.refresh_token && !String(driveRecord.refresh_token).startsWith('enc:v1:')))) {
    driveDoc.ref.update({ access_token: encryptToken(decryptToken(driveRecord.access_token)), refresh_token: encryptToken(decryptToken(driveRecord.refresh_token)) }).catch(()=>{});
  }
  return client;
};

// Central error reply. If Google says invalid_grant, the refresh token is
// dead (revoked/expired) and the user must reconnect that drive.
const sendDriveError = async (res: express.Response, error: any, driveDoc: any, fallback: string) => {
  if (isInvalidGrant(error)) {
    try { await driveDoc?.ref.update({ status: 'error' }); } catch {}
    if (!res.headersSent) {
      return res.status(401).json({
        error: 'Google Drive access expired. Please reconnect this drive.',
        code: 'REAUTH_REQUIRED',
        driveId: driveDoc?.id
      });
    }
    return;
  }
  console.error(fallback + ':', error);
  if (!res.headersSent) res.status(500).json({ error: fallback });
};

// ---- Media streaming helpers ----
// Drive's alt=media endpoint returns the ORIGINAL bytes (often HEVC from a
// phone). Browsers need exact 206 responses to find the MP4 moov atom and to
// seek in a 100 MB file, so ranges are parsed/clamped here and synthesised
// by slicing when an upstream ignores Range instead of trusting it blindly.

// Drive sometimes stores audio/documents as application/octet-stream; serving
// that with nosniff makes the browser refuse to play/preview. Recover a real
// type from the extension for known media/document formats.
const EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', amr: 'audio/amr',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  json: 'application/json', xml: 'application/xml',
};
function effectiveMime(mime: string, name?: string): string {
  if (mime && mime !== 'application/octet-stream' && mime !== 'binary/octet-stream') return mime;
  const ext = (name?.split('.').pop() || '').toLowerCase();
  return EXT_MIME[ext] || mime || 'application/octet-stream';
}
function isSafeInlineMime(mime: string): boolean {
  // text/html deliberately excluded (stored-XSS); it stays sandboxed/download.
  return /^(image\/(?!svg\+xml)|video\/|audio\/|text\/(plain|csv|markdown))/.test(mime)
    || mime === 'application/pdf' || mime === 'application/json';
}

type ByteRange = { start: number; end: number };
function parseByteRange(header: unknown, size: number): ByteRange | null | 'invalid' {
  if (!header || !Number.isFinite(size) || size <= 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (!m[1] && !m[2])) return 'invalid';
  let start: number, end: number;
  if (!m[1]) { const suffix = Number(m[2]); if (!suffix) return 'invalid'; start = Math.max(0, size - suffix); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return 'invalid';
  return { start, end };
}
async function pipeWebBody(body: any, res: express.Response, skip = 0, limit = Number.POSITIVE_INFINITY) {
  if (!body) { res.end(); return; }
  const reader = body.getReader();
  let remainingSkip = skip, remaining = limit;
  const onClose = () => { reader.cancel().catch(() => {}); };
  res.once('close', onClose);
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      let chunk = Buffer.from(value);
      if (remainingSkip > 0) {
        if (chunk.length <= remainingSkip) { remainingSkip -= chunk.length; continue; }
        chunk = chunk.subarray(remainingSkip); remainingSkip = 0;
      }
      if (chunk.length > remaining) chunk = chunk.subarray(0, remaining);
      remaining -= chunk.length;
      if (!res.write(chunk)) await new Promise<void>(resolve => res.once('drain', resolve));
      if ((res as any).destroyed) break;
    }
  } finally { res.off('close', onClose); try { await reader.cancel(); } catch {} if (!(res as any).destroyed) res.end(); }
}
async function proxyMedia(req: express.Request, res: express.Response, upstream: any, opts: { size: number; mime: string; name: string; inline: boolean; range: ByteRange | null; source: string }) {
  const { size, mime, name, inline, range, source } = opts;
  res.setHeader('Content-Type', inline ? mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', contentDisposition(name || 'file', inline));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600, no-transform');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-MyCloudHub-Media-Source', source);
  if (!inline) res.setHeader('Content-Security-Policy', 'sandbox');
  else { res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', "frame-ancestors 'self'"); }
  if (range) {
    const length = range.end - range.start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader('Content-Length', String(length));
    if (req.method === 'HEAD') { try { await upstream.body?.cancel(); } catch {} return res.end(); }
    // Upstream honoured Range (206): body already starts at range.start.
    // Upstream ignored it (200): slice the exact window ourselves.
    return pipeWebBody(upstream.body, res, upstream.status === 206 ? 0 : range.start, length);
  }
  res.status(200);
  if (size > 0) res.setHeader('Content-Length', String(size));
  if (req.method === 'HEAD') { try { await upstream.body?.cancel(); } catch {} return res.end(); }
  return pipeWebBody(upstream.body, res);
}
// google-auth-library v10 getRequestHeaders() resolves to a fetch Headers
// instance, NOT a plain object — spreading it ({...headers}) silently drops
// the Authorization header, so Drive answered 401 and every audio/video/PDF
// stream failed while thumbnails (which pass Headers through) kept working.
async function authHeaderObject(oauth2Client: any, url: string): Promise<Record<string, string>> {
  const h: any = await oauth2Client.getRequestHeaders(url);
  if (h && typeof h.entries === 'function') return Object.fromEntries(h.entries());
  return { ...(h || {}) };
}
async function fetchDriveOriginal(oauth2Client: any, fileId: string, range: ByteRange | null, signal?: AbortSignal) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const headers: any = { ...(await authHeaderObject(oauth2Client, url)), 'Accept-Encoding': 'identity' };
  if (range) headers.Range = `bytes=${range.start}-${range.end}`;
  return fetch(url, { headers, signal, redirect: 'follow' });
}
// Google already transcodes Drive videos for its own player. The undocumented
// get_video_info endpoint exposes those H.264 renditions; with the owner's
// OAuth token it can work for private files where the /preview iframe fails
// (wrong Google account / third-party cookies in the iframe). The rendition
// URL is IP-bound, so it is fetched and proxied from this server, never
// handed to the browser. Any failure falls back to the original stream.
const compatCache = new Map<string, { url: string; mime: string; size: number; at: number }>();
async function fetchCompatVideo(oauth2Client: any, driveId: string, fileId: string, range: ByteRange | null, signal?: AbortSignal) {
  const key = `${driveId}:${fileId}`;
  const cached = compatCache.get(key);
  const tryUrl = async (entry: { url: string; mime: string; size: number }) => {
    const headers: any = { 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0' };
    if (range) headers.Range = `bytes=${range.start}-${range.end}`;
    const r = await fetch(entry.url, { headers, signal, redirect: 'follow' });
    return (r.ok || r.status === 206) ? { response: r, mime: entry.mime, size: entry.size } : null;
  };
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    const hit = await tryUrl(cached).catch(() => null);
    if (hit) return hit;
    compatCache.delete(key);
  }
  for (const host of ['docs.google.com', 'drive.google.com']) {
    try {
      const infoUrl = `https://${host}/get_video_info?docid=${encodeURIComponent(fileId)}&eurl=${encodeURIComponent(APP_URL)}`;
      const headers: any = { ...(await authHeaderObject(oauth2Client, infoUrl)), 'User-Agent': 'Mozilla/5.0' };
      const infoRes = await fetch(infoUrl, { headers, signal });
      if (!infoRes.ok) continue;
      const params = new URLSearchParams(await infoRes.text());
      if (params.get('status') !== 'ok') continue;
      const candidates: { url: string; mime: string; height: number; size: number }[] = [];
      const fmt = params.get('fmt_stream_map') || '';
      const itagHeight: Record<string, number> = { '18': 360, '59': 480, '78': 480, '22': 720, '37': 1080, '38': 2160 };
      for (const part of fmt.split(',')) {
        const [itag, url] = part.split('|');
        if (url && itagHeight[itag]) candidates.push({ url, mime: 'video/mp4', height: itagHeight[itag], size: 0 });
      }
      for (const part of (params.get('adaptive_fmts') || '').split(',')) {
        const q = new URLSearchParams(part);
        const type = q.get('type') || '', url = q.get('url') || '';
        // Progressive H.264+AAC only: adaptive video-only renditions have no audio.
        if (url && type.startsWith('video/mp4') && /avc1/.test(type) && q.get('audio_channels')) {
          const h = parseInt(q.get('quality_label') || '0', 10) || 0;
          candidates.push({ url, mime: 'video/mp4', height: h, size: Number(q.get('clen') || 0) });
        }
      }
      if (!candidates.length) continue;
      candidates.sort((a, b) => (Math.abs(a.height - 720) - Math.abs(b.height - 720)) || (b.height - a.height));
      for (const c of candidates.slice(0, 3)) {
        // Size is needed for exact Content-Range; probe length when unknown.
        let size = c.size;
        if (!size) {
          const probe = await fetch(c.url, { headers: { Range: 'bytes=0-0', 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0' }, signal }).catch(() => null);
          const cr = probe?.headers.get('content-range') || '';
          size = Number(cr.split('/')[1] || 0);
          try { await probe?.body?.cancel(); } catch {}
        }
        if (!size) continue;
        const entry = { url: c.url, mime: c.mime, size };
        const hit = await tryUrl(entry).catch(() => null);
        if (hit) { compatCache.set(key, { ...entry, at: Date.now() }); return hit; }
      }
    } catch { /* try next host / fall back to original */ }
  }
  return null;
}


// Every account only ever sees its own connected drives.
async function ownDrives(req: AuthRequest) {
  const snap = await db.collection('drives').where('user_id', '==', req.user!.id).where('provider', '==', 'google').get();
  return snap.docs;
}


// OAuth finish: popup mode lands on /oauth-complete (postMessages the opener
// and closes); redirect mode returns to /drives with a notice. Error text is
// always user-readable — raw Google error codes never reach the UI.
type OAuthMode = 'popup' | 'redirect';
const oauthModeOf = (v: unknown): OAuthMode => v === 'popup' ? 'popup' : 'redirect';
function oauthFinish(res: express.Response, mode: OAuthMode, ok: boolean, message: string) {
  if (mode === 'popup') {
    return res.redirect(`/oauth-complete?status=${ok ? 'success' : 'error'}&message=${encodeURIComponent(message)}`);
  }
  return res.redirect(ok ? '/drives?connected=true' : '/drives?error=' + encodeURIComponent(message));
}
function friendlyOAuthError(raw: unknown): string {
  const code = String((raw as any)?.response?.data?.error || (raw as any)?.code || raw || '');
  const desc = String((raw as any)?.response?.data?.error_description || (raw as any)?.message || '');
  const hay = `${code} ${desc}`.toLowerCase();
  if (hay.includes('access_denied')) return 'Google sign-in was cancelled. No Drive was connected — tap Connect Drive to try again.';
  if (hay.includes('disallowed_useragent')) return 'Google sign-in does not work inside this in-app browser. Please open MyCloudHub in Chrome or Safari and connect your Drive there.';
  if (hay.includes('redirect_uri_mismatch')) return 'Drive connection is misconfigured (redirect URI mismatch). The app owner needs to add this exact redirect URI in Google Cloud Console: ' + APP_URL + '/api/drives/google/callback';
  if (hay.includes('invalid_client') || hay.includes('unauthorized_client')) return 'Drive connection is misconfigured (Google client credentials). The app owner needs to check GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.';
  if (hay.includes('invalid_grant')) return 'The Google sign-in link expired or was already used. Please tap Connect Drive and try again.';
  if (hay.includes('admin_policy_enforced') || hay.includes('org_internal')) return 'Your Google Workspace admin has blocked this app for your account. Try a personal Google account, or ask your admin to allow MyCloudHub.';
  return 'Google Drive connection failed. Please check your internet connection and try again.';
}

// 1. Initiate OAuth
router.get('/google/connect', async (req: AuthRequest, res) => {
  const mode = oauthModeOf(req.query.mode);
  const session = await verifySession(req);
  if (!session) {
    return mode === 'popup'
      ? oauthFinish(res, mode, false, 'Your MyCloudHub session expired. Please sign in again in the main window, then connect your Drive.')
      : res.redirect('/login?error=' + encodeURIComponent('Please sign in again to connect your Drive.'));
  }
  req.user = { id: session.id, email: session.user.email, name: session.user.name };
  try {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return oauthFinish(res, mode, false, 'Drive connection is not set up on the server yet (missing Google credentials).');
    }
    const oauth2Client = getOAuth2Client(req);
    const scopes = [
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile'
    ];

    // Reconnect: pre-select the same Google account
    let loginHint: string | undefined;
    const reconnectId = req.query.driveId as string | undefined;
    if (reconnectId) {
      const d = await db.collection('drives').doc(reconnectId).get();
      if (d.exists && d.data()!.user_id === req.user.id) loginHint = d.data()!.email;
    }

    const nonce = crypto.randomBytes(32).toString('hex');
    await db.collection('oauthStates').doc(sha256(nonce)).set({ user_id: req.user!.id, mode, expires_at: new Date(Date.now()+10*60000).toISOString() });
    const payload = Buffer.from(JSON.stringify({ u: req.user!.id, n: nonce, mode, exp: Date.now()+10*60000 })).toString('base64url');
    const sig = crypto.createHmac('sha256', JWT_SECRET!).update(payload).digest('base64url');
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: scopes,
      state: `${payload}.${sig}`,
      ...(loginHint ? { login_hint: loginHint } : {})
    });
    res.redirect(url);
  } catch (error) {
    console.error('Error initiating Google OAuth:', error);
    oauthFinish(res, mode, false, friendlyOAuthError(error));
  }
});

// 2. Google OAuth Callback
router.get('/google/callback', async (req, res) => {
  // Recover popup/redirect mode from the signed state before anything else,
  // so even Google-side errors land in the right window with a clear message.
  let mode: OAuthMode = 'redirect';
  try {
    const rawPayload = String(req.query.state || '').split('.')[0];
    if (rawPayload) mode = oauthModeOf(JSON.parse(Buffer.from(rawPayload, 'base64url').toString())?.mode);
  } catch { /* invalid state handled below */ }
  try {
    const { code, error, state } = req.query;

    if (error) {
      console.error('OAuth error from Google:', error);
      return oauthFinish(res, mode, false, friendlyOAuthError(error));
    }

    if (!code || !state) {
      return oauthFinish(res, mode, false, 'Google did not return a sign-in code. Please tap Connect Drive and try again.');
    }

    const [payload, sig] = String(state).split('.');
    const expected = payload ? crypto.createHmac('sha256', JWT_SECRET!).update(payload).digest('base64url') : '';
    if (!payload || !sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return oauthFinish(res, mode, false, 'This Google sign-in link is invalid. Please tap Connect Drive and try again in the same browser.');
    let stateData:any; try { stateData = JSON.parse(Buffer.from(payload,'base64url').toString()); } catch { return oauthFinish(res, mode, false, 'This Google sign-in link is invalid. Please tap Connect Drive and try again in the same browser.'); }
    if (!stateData.u || !stateData.n || stateData.exp < Date.now()) return oauthFinish(res, mode, false, 'This Google sign-in link expired (links last 10 minutes). Please tap Connect Drive and try again.');
    const nonceDoc = await db.collection('oauthStates').doc(sha256(stateData.n)).get();
    if (!nonceDoc.exists || nonceDoc.data()!.user_id !== stateData.u) return oauthFinish(res, mode, false, 'This Google sign-in link is invalid. Please tap Connect Drive and try again in the same browser.');
    await nonceDoc.ref.delete();
    const session = await verifySession(req);
    if (!session || session.id !== stateData.u) return mode === 'popup' ? oauthFinish(res, mode, false, 'You were signed out during Google sign-in, or finished in a different browser. Sign in to MyCloudHub in this browser, then connect your Drive again.') : res.redirect('/login?error=' + encodeURIComponent('Please sign in again in this browser to connect your Drive.'));
    const userId = stateData.u as string;

    const oauth2Client = getOAuth2Client(req);
    const { tokens } = await oauth2Client.getToken(code as string);
    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();

    const providerAccountId = userInfo.data.id;
    const email = userInfo.data.email;
    const name = userInfo.data.name;
    const avatar = userInfo.data.picture;

    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    const about = await drive.about.get({ fields: 'storageQuota' });

    const quota = about.data.storageQuota;
    const totalSpace = parseInt(quota?.limit || '0', 10);
    const usedSpace = parseInt(quota?.usage || '0', 10);

    // FIX: Check existing drive BEFORE using it
    const existingDriveSnapshot = await db.collection('drives')
      .where('user_id', '==', userId)
      .where('provider', '==', 'google')
      .where('provider_account_id', '==', providerAccountId)
      .get();

    if (existingDriveSnapshot.empty) {
      const allDrives = await db.collection('drives')
        .where('user_id', '==', userId)
        .where('provider', '==', 'google')
        .get();
      if (allDrives.size >= 20) {
        return oauthFinish(res, mode, false, 'Maximum of 20 Google Drive accounts reached. Disconnect one drive before adding another.');
      }
    }

    const newDriveData = {
      user_id: userId,
      provider: 'google',
      provider_account_id: providerAccountId,
      email: email,
      name: name,
      avatar_url: avatar,
      access_token: encryptToken(tokens.access_token),
      expires_at: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
      used_space: usedSpace,
      total_space: totalSpace,
      status: 'healthy',
      last_sync: new Date().toISOString(),
      updated_at: new Date().toISOString()
    } as any;

    if (!existingDriveSnapshot.empty) {
      const existingDoc = existingDriveSnapshot.docs[0];
      newDriveData.refresh_token = tokens.refresh_token ? encryptToken(tokens.refresh_token) : existingDoc.data().refresh_token;
      await existingDoc.ref.update(newDriveData);
    } else {
      newDriveData.refresh_token = encryptToken(tokens.refresh_token);
      newDriveData.created_at = new Date().toISOString();
      const newRef = db.collection('drives').doc();
      newDriveData.id = newRef.id;
      await newRef.set(newDriveData);
    }

    // Reconnected account leaves the disconnected-history list.
    try {
      const hist = await db.collection('driveHistory').where('user_id','==',userId).where('provider_account_id','==',providerAccountId).get();
      await Promise.all(hist.docs.map(d=>d.ref.delete()));
    } catch { /* history cleanup is best-effort */ }
    oauthFinish(res, mode, true, 'Google Drive connected successfully.');
  } catch (error) {
    console.error('Google OAuth callback error:', error);
    oauthFinish(res, mode, false, friendlyOAuthError(error));
  }
});


// 3. Get User Drives
router.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const docs = await ownDrives(req);
    const sanitizedDrives = docs.map(doc => sanitizeDrive(doc.data(), doc.id));
    res.json({ drives: sanitizedDrives });
  } catch (error) {
    console.error('Error fetching drives:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---- Disconnected drive history ----
// When a drive is disconnected its tokens are deleted, but a small snapshot
// (account, connected/disconnected dates, file count, storage) is kept in
// driveHistory so the user can see what was connected before.
const sanitizeHistory=(d:any,id?:string)=>({id:d.id||id,provider:d.provider,email:d.email,name:d.name,avatar_url:d.avatar_url||null,used_space:d.used_space||0,total_space:d.total_space||0,file_count:(typeof d.file_count==='number'?d.file_count:null),connected_at:d.connected_at||null,last_sync:d.last_sync||null,disconnected_at:d.disconnected_at||null});
router.get('/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const snap = await db.collection('driveHistory').where('user_id','==',req.user!.id).get();
    const history = snap.docs.map(d=>sanitizeHistory(d.data(),d.id))
      .sort((a,b)=>String(b.disconnected_at||'').localeCompare(String(a.disconnected_at||'')));
    res.json({ history });
  } catch (error) { console.error('Error fetching drive history:', error); res.status(500).json({ error: 'Internal server error' }); }
});
router.delete('/history/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const doc = await db.collection('driveHistory').doc(req.params.id).get();
    if (!doc.exists || doc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'History entry not found' });
    await doc.ref.delete();
    res.json({ success: true });
  } catch (error) { console.error('Error deleting drive history:', error); res.status(500).json({ error: 'Failed to remove history entry' }); }
});



// ---- Memories (On this day) + Albums ----
// Memories: photos/videos created on today's month/day in earlier years,
// across all connected drives. Client sends its local month/day/year.
router.get('/memories', requireAuth, async (req: AuthRequest, res) => {
  const month = Math.min(12, Math.max(1, parseInt(String(req.query.month || ''), 10) || new Date().getUTCMonth() + 1));
  const day = Math.min(31, Math.max(1, parseInt(String(req.query.day || ''), 10) || new Date().getUTCDate()));
  const year = parseInt(String(req.query.year || ''), 10) || new Date().getUTCFullYear();
  try {
    const driveDocs = await ownDrives(req);
    const per = await Promise.all(driveDocs.map(async (doc) => {
      const driveRecord = doc.data();
      try {
        const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, doc, driveRecord) });
        const out: any[] = []; let pageToken: string | undefined;
        do {
          const r = await drive.files.list({
            q: "trashed = false and (mimeType contains 'image/' or mimeType contains 'video/')",
            fields: 'nextPageToken, files(id,name,mimeType,size,createdTime,modifiedTime)',
            pageSize: 1000, pageToken,
          });
          out.push(...(r.data.files || [])); pageToken = r.data.nextPageToken || undefined;
        } while (pageToken && out.length < 20000);
        return out.map(f => ({ ...f, driveId: driveRecord.id || doc.id, driveName: driveRecord.name }));
      } catch { return []; }
    }));
    let files = per.flat().filter(f => {
      const d = new Date(f.createdTime || f.modifiedTime || '');
      return !isNaN(d.getTime()) && d.getUTCMonth() + 1 === month && d.getUTCDate() === day && d.getUTCFullYear() < year;
    });
    if (!validVaultToken(req.user!.id, vaultTokenOf(req))) {
      const hidden = await hiddenVaultSet(req);
      if (hidden.size) files = files.filter(f => !hidden.has(vaultKey(f.driveId, f.id)));
    }
    const groups: Record<string, any[]> = {};
    for (const f of files) {
      const y = new Date(f.createdTime || f.modifiedTime).getUTCFullYear();
      (groups[y] = groups[y] || []).push(f);
    }
    const memories = Object.entries(groups)
      .map(([y, items]) => ({ year: Number(y), yearsAgo: year - Number(y), items: items.slice(0, 60) }))
      .sort((a, b) => a.yearsAgo - b.yearsAgo);
    res.json({ memories, month, day, year });
  } catch (error) { console.error('Memories error:', error); res.status(500).json({ error: 'Could not load memories' }); }
});

// Albums live in Firestore; items only reference Drive files (nothing is
// copied or moved in Drive when a photo is added/removed).
const albumView = (d: any, id: string) => ({ id, name: d.name, items: Array.isArray(d.items) ? d.items : [], itemCount: Array.isArray(d.items) ? d.items.length : 0, created_at: d.created_at, updated_at: d.updated_at });
async function ownAlbum(req: AuthRequest, id: string) {
  const doc = await db.collection('albums').doc(id).get();
  if (!doc.exists || doc.data()!.user_id !== req.user!.id) return null;
  return doc;
}
router.get('/albums', requireAuth, async (req: AuthRequest, res) => {
  const snap = await db.collection('albums').where('user_id', '==', req.user!.id).get();
  const albums = snap.docs.map(d => albumView(d.data(), d.id))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  res.json({ albums });
});
router.post('/albums', requireAuth, async (req: AuthRequest, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'Album name is required.' });
  const ref = db.collection('albums').doc();
  const data = { user_id: req.user!.id, name, items: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  await ref.set(data);
  res.json({ album: albumView(data, ref.id) });
});
router.patch('/albums/:id', requireAuth, async (req: AuthRequest, res) => {
  const doc = await ownAlbum(req, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Album not found' });
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'Album name is required.' });
  await doc.ref.update({ name, updated_at: new Date().toISOString() });
  res.json({ album: albumView({ ...doc.data(), name }, doc.id) });
});
router.delete('/albums/:id', requireAuth, async (req: AuthRequest, res) => {
  const doc = await ownAlbum(req, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Album not found' });
  await doc.ref.delete();
  res.json({ success: true });
});
router.post('/albums/:id/items', requireAuth, async (req: AuthRequest, res) => {
  const doc = await ownAlbum(req, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Album not found' });
  const incoming = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
  const validDriveIds = new Set((await ownDrives(req)).map(d => d.data().id || d.id));
  const items = Array.isArray(doc.data()!.items) ? [...doc.data()!.items] : [];
  const seen = new Set(items.map((i: any) => `${i.driveId}_${i.fileId}`));
  let added = 0;
  for (const raw of incoming) {
    const driveId = String(raw?.driveId || ''), fileId = String(raw?.fileId || raw?.id || '');
    if (!validDriveIds.has(driveId) || !fileId || seen.has(`${driveId}_${fileId}`) || items.length >= 2000) continue;
    seen.add(`${driveId}_${fileId}`); added++;
    items.push({ driveId, fileId, name: String(raw?.name || '').slice(0, 200), mimeType: String(raw?.mimeType || ''), addedAt: new Date().toISOString() });
  }
  await doc.ref.update({ items, updated_at: new Date().toISOString() });
  res.json({ success: true, added, album: albumView({ ...doc.data(), items }, doc.id) });
});
router.delete('/albums/:id/items/:driveId/:fileId', requireAuth, async (req: AuthRequest, res) => {
  const doc = await ownAlbum(req, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Album not found' });
  const items = (Array.isArray(doc.data()!.items) ? doc.data()!.items : [])
    .filter((i: any) => !(i.driveId === req.params.driveId && i.fileId === req.params.fileId));
  await doc.ref.update({ items, updated_at: new Date().toISOString() });
  res.json({ success: true, album: albumView({ ...doc.data(), items }, doc.id) });
});

// ---- Private Vault (password-locked hidden files/folders) ----
// Vault items stay in Google Drive; MyCloudHub hides them from every list,
// search and content route until the vault password unlocks a short-lived
// token (15 minutes). The password is bcrypt-hashed in Firestore.
const vaultKey = (driveId: string, fileId: string) => `${driveId}_${fileId}`;
const vaultSetCache = new Map<string, { at: number; set: Set<string> }>();
async function vaultSet(userId: string): Promise<Set<string>> {
  const hit = vaultSetCache.get(userId);
  if (hit && Date.now() - hit.at < 60_000) return hit.set;
  try {
    const snap = await db.collection('vaultItems').where('user_id', '==', userId).get();
    const set = new Set(snap.docs.map(d => vaultKey(d.data().driveId, d.data().fileId)));
    vaultSetCache.set(userId, { at: Date.now(), set });
    return set;
  } catch { return hit?.set || new Set(); }
}
const signVaultToken = (userId: string) => {
  const exp = Date.now() + 15 * 60000;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`vault:${userId}:${exp}`).digest('base64url');
  return `${exp}.${sig}`;
};
const validVaultToken = (userId: string, token: unknown) => {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`vault:${userId}:${exp}`).digest('base64url');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
};
const vaultTokenOf = (req: express.Request) => (req.headers['x-vault-token'] as string) || String(req.query.vt || '');
// Returns true when access may proceed. Sends 423 when the file is vaulted
// and the request carries no valid unlock token.
async function hiddenVaultSet(req: AuthRequest): Promise<Set<string>> {
  return vaultSet(req.user!.id);
}
async function vaultGuard(req: AuthRequest, res: express.Response, driveId: string, fileId: string): Promise<boolean> {
  const set = await hiddenVaultSet(req);
  if (!set.has(vaultKey(driveId, fileId))) return true;
  if (validVaultToken(req.user!.id, vaultTokenOf(req))) return true;
  res.status(423).json({ error: 'This item is in your Private Vault. Unlock the vault to open it.', code: 'VAULT_LOCKED' });
  return false;
}
router.get('/vault/status', requireAuth, async (req: AuthRequest, res) => {
  const doc = await db.collection('vaultSettings').doc(req.user!.id).get();
  const items = await vaultSet(req.user!.id);
  res.json({ hasPassword: doc.exists && !!doc.data()?.pwHash, itemCount: items.size, unlocked: validVaultToken(req.user!.id, vaultTokenOf(req)) });
});
router.post('/vault/setup', requireAuth, rateLimit({ windowMs: 3600000, max: 20 }), async (req: AuthRequest, res) => {
  const password = String(req.body?.password || '');
  if (password.length < 4 || password.length > 100) return res.status(400).json({ error: 'Vault password must be at least 4 characters.' });
  const ref = db.collection('vaultSettings').doc(req.user!.id);
  const existing = await ref.get();
  if (existing.exists && existing.data()?.pwHash) return res.status(409).json({ error: 'Vault password is already set. Unlock the vault to change it.' });
  await ref.set({ pwHash: await bcrypt.hash(password, 10), createdAt: new Date().toISOString() });
  res.json({ success: true, token: signVaultToken(req.user!.id) });
});
router.post('/vault/unlock', requireAuth, rateLimit({ windowMs: 900000, max: 30 }), async (req: AuthRequest, res) => {
  const doc = await db.collection('vaultSettings').doc(req.user!.id).get();
  if (!doc.exists || !doc.data()?.pwHash) return res.status(404).json({ error: 'No vault password set yet.' });
  const ok = await bcrypt.compare(String(req.body?.password || ''), doc.data()!.pwHash);
  if (!ok) return res.status(401).json({ error: 'Wrong vault password.' });
  res.json({ success: true, token: signVaultToken(req.user!.id) });
});
router.post('/vault/change-password', requireAuth, rateLimit({ windowMs: 3600000, max: 20 }), async (req: AuthRequest, res) => {
  if (!validVaultToken(req.user!.id, vaultTokenOf(req))) return res.status(423).json({ error: 'Unlock the vault first.', code: 'VAULT_LOCKED' });
  const password = String(req.body?.password || '');
  if (password.length < 4 || password.length > 100) return res.status(400).json({ error: 'Vault password must be at least 4 characters.' });
  await db.collection('vaultSettings').doc(req.user!.id).set({ pwHash: await bcrypt.hash(password, 10), updatedAt: new Date().toISOString() }, { merge: true });
  res.json({ success: true, token: signVaultToken(req.user!.id) });
});
router.get('/vault/items', requireAuth, async (req: AuthRequest, res) => {
  if (!validVaultToken(req.user!.id, vaultTokenOf(req))) return res.status(423).json({ error: 'Unlock the vault first.', code: 'VAULT_LOCKED' });
  const snap = await db.collection('vaultItems').where('user_id', '==', req.user!.id).get();
  const items = snap.docs.map(d => { const x: any = d.data(); return { driveId: x.driveId, id: x.fileId, name: x.name, mimeType: x.mimeType, size: x.size, modifiedTime: x.modifiedTime, thumbnailLink: x.thumbnailLink, webViewLink: x.webViewLink, driveName: x.driveName, addedAt: x.addedAt }; })
    .sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  res.json({ items });
});
router.post('/vault/items', requireAuth, async (req: AuthRequest, res) => {
  const { driveId, fileId, name, mimeType, size, modifiedTime, thumbnailLink, webViewLink, driveName } = req.body || {};
  if (typeof driveId !== 'string' || !validDriveId(fileId)) return res.status(400).json({ error: 'Invalid file' });
  const settings = await db.collection('vaultSettings').doc(req.user!.id).get();
  if (!settings.exists || !settings.data()?.pwHash) return res.status(409).json({ error: 'Set a vault password first.', code: 'VAULT_NO_PASSWORD' });
  const driveDoc = await getDriveDocCached(driveId);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  await db.collection('vaultItems').doc(`${req.user!.id}_${driveId}_${fileId}`).set({
    user_id: req.user!.id, driveId, fileId,
    name: String(name || 'Untitled').slice(0, 300), mimeType: String(mimeType || ''),
    size: String(size || ''), modifiedTime: String(modifiedTime || ''),
    thumbnailLink: String(thumbnailLink || ''), webViewLink: String(webViewLink || ''),
    driveName: String(driveName || driveDoc.data()!.name || ''), addedAt: new Date().toISOString(),
  });
  vaultSetCache.delete(req.user!.id);
  res.json({ success: true });
});
router.delete('/vault/items/:driveId/:fileId', requireAuth, async (req: AuthRequest, res) => {
  if (!validVaultToken(req.user!.id, vaultTokenOf(req))) return res.status(423).json({ error: 'Unlock the vault first.', code: 'VAULT_LOCKED' });
  await db.collection('vaultItems').doc(`${req.user!.id}_${req.params.driveId}_${req.params.fileId}`).delete();
  vaultSetCache.delete(req.user!.id);
  res.json({ success: true });
});

// 4. Create resumable upload session
router.post('/:id/upload/session', requireAuth, async (req: AuthRequest, res) => {
  let driveDoc: any;
  try {
    const { id } = req.params;
    const { name, mimeType, parentId, size } = req.body;

    if (typeof name!=='string'||!name.trim()||name.length>255||typeof mimeType!=='string'||!/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)||(parentId&&!validDriveId(parentId))||(size!==undefined&&(!Number.isFinite(Number(size))||Number(size)<0||Number(size)>5*1024**4))) {
      return res.status(400).json({ error: 'Invalid upload details' });
    }

    driveDoc = await getDriveDocCached(id);
    if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
    const driveRecord = driveDoc.data()!;
    if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    // Refreshes automatically if the access token is expired
    const { token } = await oauth2Client.getAccessToken();
    if (!token) throw new Error('invalid_grant: no access token');

    const headers: Record<string, string> = {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Upload-Content-Length': String(size ?? 0),
      'X-Upload-Content-Type': mimeType
    };
    // Needed so the browser is allowed (CORS) to PUT directly to the upload URL
    if (req.headers.origin) headers['Origin'] = req.headers.origin as string;

    const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name,
        parents: parentId && parentId !== 'root' ? [parentId] : []
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Failed to create upload session:', errorText);
      if (response.status === 401) {
        return res.status(401).json({ error: 'Google Drive access expired. Please reconnect this drive.', code: 'REAUTH_REQUIRED', driveId: driveDoc.id });
      }
      return res.status(response.status).json({ error: 'Failed to create upload session' });
    }

    const uploadUrl = response.headers.get('location');
    if (!uploadUrl) {
      return res.status(500).json({ error: 'No upload URL returned from Google' });
    }

    res.json({ uploadUrl });
  } catch (err) {
    await sendDriveError(res, err, driveDoc, 'Failed to create upload session');
  }
});


// ---- AI photo tags / caption / OCR (Gemini free tier) ----
// Privacy: default OFF. Only runs when the user enabled AI in Profile AND
// GEMINI_API_KEY is set in the hosting env (never in chat/repo). The client
// sends a small (<=512px) JPEG thumbnail, never the original photo.
const geminiKey = () => process.env.GEMINI_API_KEY || '';
const geminiModel = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'; // gemini-2.0-flash shut down 2026-06-01; 3.5-flash-lite is current free-tier replacement
async function aiEnabledFor(userId: string): Promise<boolean> {
  try { const u = await db.collection('users').doc(userId).get(); return u.exists && u.data()?.preferences?.aiEnabled === true; } catch { return false; }
}
router.get('/ai/status', requireAuth, async (req: AuthRequest, res) => {
  const now = new Date();
  const hourKey = now.toISOString().slice(0, 13), dayKey = now.toISOString().slice(0, 10);
  let usedHour = 0, usedToday = 0, totalTagged = 0;
  try {
    const u = await db.collection('aiUsage').doc(req.user!.id).get();
    const d: any = u.exists ? u.data() : {};
    usedHour = d.hourKey === hourKey ? Number(d.hourCount || 0) : 0;
    usedToday = d.dayKey === dayKey ? Number(d.dayCount || 0) : 0;
    const idx = await db.collection('aiFileIndex').where('user_id', '==', req.user!.id).get();
    totalTagged = idx.size;
  } catch {}
  const reset = new Date(now); reset.setUTCMinutes(0, 0, 0); reset.setUTCHours(reset.getUTCHours() + 1);
  res.json({ configured: !!geminiKey(), enabled: await aiEnabledFor(req.user!.id), model: geminiModel(),
    usage: { usedHour, limitHour: 60, remainingHour: Math.max(0, 60 - usedHour), usedToday, totalTagged, resetAt: reset.toISOString() } });
});
router.get('/ai/index', requireAuth, async (req: AuthRequest, res) => {
  try {
    const snap = await db.collection('aiFileIndex').where('user_id', '==', req.user!.id).get();
    const items = snap.docs.map(d => { const x: any = d.data(); return { driveId: x.driveId, fileId: x.fileId, name: x.name, tags: x.tags || [], caption: x.caption || '' }; });
    res.json({ items });
  } catch { res.json({ items: [] }); }
});
router.get('/ai/indexed', requireAuth, async (req: AuthRequest, res) => {
  try {
    const snap = await db.collection('aiFileIndex').where('user_id', '==', req.user!.id).get();
    res.json({ indexed: snap.docs.map(d => { const x: any = d.data(); return `${x.driveId}_${x.fileId}`; }) });
  } catch { res.json({ indexed: [] }); }
});
router.post('/ai/analyze', requireAuth, rateLimit({ windowMs: 3600000, max: 60 }), async (req: AuthRequest, res) => {
  const { driveId, fileId, name, mimeType, size, imageBase64 } = req.body || {};
  if (!validDriveId(driveId) || !validDriveId(fileId) || typeof imageBase64 !== 'string' || imageBase64.length > 900000)
    return res.status(400).json({ error: 'Invalid analyze request' });
  if (!geminiKey()) return res.status(503).json({ error: 'AI is not set up yet — add GEMINI_API_KEY.' });
  if (!(await aiEnabledFor(req.user!.id))) return res.status(403).json({ error: 'AI is off — turn on AI photo search in Profile.' });
  const driveDoc = await getDriveDocCached(driveId);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const model = geminiModel();
    const prompt = 'Describe this image for a personal photo library search index. Reply ONLY with JSON: {"tags":["8-12 short lowercase tags in English and Hinglish, e.g. beach, samundar, family, shaadi, document, bill"],"caption":"one short sentence describing the image","ocrText":"all readable text in the image, empty string if none"}';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey() },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }] }], generationConfig: { responseMimeType: 'application/json' } }),
    });
    if (!r.ok) {
      const detail = await r.json().catch(() => null) as any;
      const gmsg = String(detail?.error?.message || '').replace(/AIza[\w-]+/g, '[key]').slice(0, 220);
      console.error('Gemini error', r.status, model, gmsg);
      const hint = r.status === 404 ? 'The AI model is outdated — the app needs an update.'
        : r.status === 400 && /api key/i.test(gmsg) ? 'GEMINI_API_KEY is incorrect — add the correct key in Vercel and redeploy.'
        : r.status === 403 ? 'Gemini free tier is unavailable for this project or the key is restricted — check the project and key in AI Studio.'
        : r.status === 429 ? 'Gemini free limit reached — please try again later.'
        : 'No response from the AI service. Please try again later.';
      return res.status(502).json({ error: hint, code: 'GEMINI_' + r.status, model, detail: gmsg || undefined });
    }
    const data: any = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '{}';
    let parsed: any = {}; try { parsed = JSON.parse(text); } catch {}
    const ai = {
      tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 15).map((s: any) => String(s).toLowerCase().slice(0, 40)) : [],
      caption: String(parsed.caption || '').slice(0, 300),
      ocrText: String(parsed.ocrText || '').slice(0, 4000),
    };
    await db.collection('aiFileIndex').doc(`${req.user!.id}_${driveId}_${fileId}`).set({
      user_id: req.user!.id, driveId, fileId,
      name: String(name || '').slice(0, 300), mimeType: String(mimeType || ''), size: String(size || ''),
      driveName: driveDoc.data()!.name || 'Google Drive',
      ...ai, analyzedAt: new Date().toISOString(),
    });
    try {
      const now = new Date(), hourKey = now.toISOString().slice(0, 13), dayKey = now.toISOString().slice(0, 10);
      const ref = db.collection('aiUsage').doc(req.user!.id);
      const cur: any = (await ref.get()).data() || {};
      await ref.set({ hourKey, dayKey,
        hourCount: cur.hourKey === hourKey ? Number(cur.hourCount || 0) + 1 : 1,
        dayCount: cur.dayKey === dayKey ? Number(cur.dayCount || 0) + 1 : 1 }, { merge: true });
    } catch {}
    res.json({ ai });
  } catch (err) { console.error('AI analyze error:', err); res.status(500).json({ error: 'AI analysis failed' }); }
});

// 5. Search across all drives (filename + AI tags/caption/OCR)
router.get('/search/all', requireAuth, async (req: AuthRequest, res) => {
  const query = req.query.q as string;
  if (!query) return res.json({ results: [] });

  const driveDocs = await ownDrives(req);
  let allResults: any[] = [];
  // AI index matches: tags / caption / OCR text (only files the user analyzed)
  try {
    const words = String(query).toLowerCase().split(/\s+/).filter(w => w.length > 1);
    const idxSnap = await db.collection('aiFileIndex').where('user_id', '==', req.user!.id).get();
    for (const doc of idxSnap.docs) {
      const d: any = doc.data();
      const hay = `${d.name} ${(d.tags || []).join(' ')} ${d.caption || ''} ${d.ocrText || ''}`.toLowerCase();
      if (words.length && words.every(w => hay.includes(w)))
        allResults.push({ id: d.fileId, name: d.name, mimeType: d.mimeType, driveId: d.driveId, driveName: d.driveName, aiTags: d.tags, aiCaption: d.caption, webViewLink: `https://drive.google.com/file/d/${d.fileId}/view` });
    }
  } catch (err) { console.error('AI index search failed', err); }

  let hasMore = false;
  for (const doc of driveDocs) {
    const driveRecord = doc.data();

    try {
      const oauth2Client = getDriveAuth(req, doc, driveRecord);

      const drive = google.drive({ version: 'v3', auth: oauth2Client });

      const pageSize = Math.min(50, Math.max(10, parseInt(String(req.query.limit||'25'),10)||25));
      const response = await drive.files.list({
        q: `name contains '${String(query).slice(0,200).replace(/\\/g,'\\\\').replace(/'/g,"\\'")}' and trashed = false`,
        fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink)',
        pageSize
      });
      if ((response.data.files || []).length >= pageSize) hasMore = true;

      const files = (response.data.files || []).filter(f => !allResults.some(r => r.id === f.id)).map(f => ({ ...f, driveName: driveRecord.name, driveId: driveRecord.id || doc.id }));
      allResults = [...allResults, ...files];
    } catch (err) {
      console.error(`Search failed for drive ${driveRecord.id}`, err);
      if (isInvalidGrant(err)) await doc.ref.update({ status: 'error' }).catch(() => {});
    }
  }

  if (!validVaultToken(req.user!.id, vaultTokenOf(req))) {
    const hidden = await hiddenVaultSet(req);
    allResults = allResults.filter(r => !hidden.has(vaultKey(r.driveId, r.id)));
  }
  res.json({ results: allResults, total: allResults.length, hasMore });
});

// Short in-memory cache for cross-drive lists. Fresh for 45s, retained for
// 15 minutes as a stale fallback so a slow Drive cannot blank the app.
// Vault state is part of the key: locked/unlocked lists must never mix.
const allModeCache = new Map<string, { at: number; files: any[] }>();
const ALL_MODES: Record<string, { q: string; orderBy: string }> = {
  recent: { q: 'trashed = false', orderBy: 'modifiedTime desc' },
  starred: { q: 'starred = true and trashed = false', orderBy: 'modifiedTime desc' },
  trash: { q: 'trashed = true', orderBy: 'modifiedTime desc' },
  shared: { q: 'sharedWithMe = true and trashed = false', orderBy: 'sharedWithMeTime desc' },
  all: { q: 'trashed = false', orderBy: 'modifiedTime desc' },
};
async function listDrivePage(req: AuthRequest, doc: any, mode: string, pageToken: string | undefined, pageSize: number) {
  const driveRecord = doc.data();
  const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, doc, driveRecord) });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response: any = await drive.files.list({
      q: ALL_MODES[mode].q, orderBy: ALL_MODES[mode].orderBy, pageToken,
      // owners omitted: details endpoint fetches it; smaller/faster payload.
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, trashedTime, thumbnailLink, webViewLink, md5Checksum)',
      pageSize,
    }, { signal: controller.signal, timeout: 8000 } as any);
    return {
      files: (response.data.files || []).map((f: any) => ({ ...f, driveName: driveRecord.name, driveId: driveRecord.id || doc.id })),
      nextPageToken: response.data.nextPageToken || undefined,
    };
  } finally { clearTimeout(timer); }
}
async function filterVault(req: AuthRequest, files: any[]) {
  if (validVaultToken(req.user!.id, vaultTokenOf(req))) return files;
  const hidden = await hiddenVaultSet(req);
  return hidden.size ? files.filter(f => !hidden.has(vaultKey(f.driveId, f.id))) : files;
}
const encodeCursor = (tokens: Record<string, string | null>) => Buffer.from(JSON.stringify({ tokens })).toString('base64url');
function decodeCursor(raw: unknown): Record<string, string | null> {
  try {
    const parsed = JSON.parse(Buffer.from(String(raw || ''), 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.tokens !== 'object') return {};
    const out: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(parsed.tokens)) if (typeof v === 'string' || v === null) out[k] = v as any;
    return out;
  } catch { return {}; }
}

// 6. Cross-drive queries. Supports ?paginated=1&pageSize=250&cursor=... :
// one page per Drive per request, partial results if a Drive times out.
router.get('/all/:mode', requireAuth, async (req: AuthRequest, res) => {
  const { mode } = req.params;
  if (!ALL_MODES[mode]) return res.json({ files: [], hasMore: false, nextCursor: null, partial: false, failedDrives: [] });
  const vaultOpen = validVaultToken(req.user!.id, vaultTokenOf(req));
  const cacheKey = `${req.user!.id}:${mode}:${vaultOpen ? 'open' : 'locked'}`;
  const limit = Math.min(20000, Math.max(0, parseInt(String(req.query.limit || '0'), 10) || 0));
  const paginated = req.query.paginated === '1';
  const stale = allModeCache.get(cacheKey);
  if (!paginated && req.query.fresh !== '1' && stale && Date.now() - stale.at < 45000) {
    res.setHeader('Cache-Control', 'private, max-age=30');
    return res.json({ files: limit ? stale.files.slice(0, limit) : stale.files, cached: true, partial: false, failedDrives: [] });
  }
  try {
    const driveDocs = await ownDrives(req);
    if (paginated) {
      const pageSize = Math.min(500, Math.max(50, parseInt(String(req.query.pageSize || '250'), 10) || 250));
      const incoming = decodeCursor(req.query.cursor);
      const hasCursor = !!req.query.cursor;
      const nextTokens: Record<string, string | null> = {};
      const failedDrives: string[] = [];
      const pages = await Promise.all(driveDocs.map(async (doc) => {
        const driveId = doc.data().id || doc.id;
        const token = hasCursor ? incoming[driveId] : undefined;
        if (hasCursor && token === null) { nextTokens[driveId] = null; return []; }
        try {
          const page = await listDrivePage(req, doc, mode, token || undefined, pageSize);
          nextTokens[driveId] = page.nextPageToken || null;
          return page.files;
        } catch (err) {
          console.error(`Query page failed for drive ${driveId}`, err);
          if (isInvalidGrant(err)) await doc.ref.update({ status: 'error' }).catch(() => {});
          failedDrives.push(doc.data().name || 'Google Drive');
          nextTokens[driveId] = null; // skip this Drive for this scan; retry rescans
          return [];
        }
      }));
      let files = await filterVault(req, pages.flat());
      files.sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());
      const hasMore = Object.values(nextTokens).some(Boolean);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ files, hasMore, nextCursor: hasMore ? encodeCursor(nextTokens) : null, partial: failedDrives.length > 0, failedDrives });
    }

    const failedDrives: string[] = [];
    const resultsArray = await Promise.all(driveDocs.map(async (doc) => {
      const out: any[] = [];
      let pageToken: string | undefined;
      try {
        do {
          const page = await listDrivePage(req, doc, mode, pageToken, 1000);
          out.push(...page.files);
          pageToken = page.nextPageToken;
        } while (pageToken && out.length < 20000);
      } catch (err) {
        console.error(`Query failed for drive ${doc.data().id || doc.id}`, err);
        if (isInvalidGrant(err)) await doc.ref.update({ status: 'error' }).catch(() => {});
        failedDrives.push(doc.data().name || 'Google Drive');
      }
      return out; // partial pages already fetched are kept
    }));
    let allFiles = await filterVault(req, resultsArray.flat());
    allFiles.sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());
    if (!allFiles.length && failedDrives.length && stale && Date.now() - stale.at < 15 * 60 * 1000) {
      return res.json({ files: limit ? stale.files.slice(0, limit) : stale.files, cached: true, stale: true, partial: true, failedDrives });
    }
    if (!failedDrives.length) allModeCache.set(cacheKey, { at: Date.now(), files: allFiles });
    res.setHeader('Cache-Control', 'private, max-age=30');
    return res.json({ files: limit ? allFiles.slice(0, limit) : allFiles, partial: failedDrives.length > 0, failedDrives });
  } catch (err) {
    console.error('Cross-drive query error:', err);
    if (stale && Date.now() - stale.at < 15 * 60 * 1000) {
      return res.json({ files: limit ? stale.files.slice(0, limit) : stale.files, cached: true, stale: true, partial: true, failedDrives: [] });
    }
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 7. Analytics: Find Duplicates
router.get('/analytics/duplicates', requireAuth, async (_req: AuthRequest, res) => { res.json({ duplicates: [] }); });

// 8. Upload a file
router.post('/:id/upload', requireAuth, upload.single('file'), async (req: AuthRequest, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { folderId = 'root' } = req.body;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);

    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    const bufferStream = new Readable();
    bufferStream.push(req.file.buffer);
    bufferStream.push(null);

    const fileMetadata = { name: req.file.originalname, parents: [folderId] };
    const media = { mimeType: req.file.mimetype, body: bufferStream };

    const response = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, mimeType, size, modifiedTime, thumbnailLink, webViewLink'
    });

    res.json({ success: true, file: response.data });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Upload failed');
  }
});

// 9. Delete a file
router.delete('/:id/files/:fileId', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    // Default: move to Google Drive trash (auto-deleted by Google after
    // 30 days, restorable until then). ?permanent=1 deletes forever.
    if (req.query.permanent === '1') {
      await drive.files.delete({ fileId: req.params.fileId });
      // A permanently deleted file must not linger in the vault list.
      await db.collection('vaultItems').doc(`${req.user!.id}_${req.params.id}_${req.params.fileId}`).delete().catch(() => {});
      return res.json({ success: true, permanent: true });
    }
    await drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: true } });
    res.json({ success: true, trashed: true });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to delete file');
  }
});

// Batch trash (or permanent delete with {permanent:true}): up to 100 files, 10 concurrent Drive calls with
// exponential backoff on rate-limit / transient errors.
router.post('/:id/files/batch-delete', requireAuth, async (req: AuthRequest, res) => {
  const permanent = req.body?.permanent === true;
  const fileIds: string[] = Array.isArray(req.body?.fileIds)
    ? req.body.fileIds.filter((x: any) => typeof x === 'string' && x).slice(0, 100) : [];
  if (!fileIds.length) return res.status(400).json({ error: 'fileIds required' });
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, driveDoc, driveRecord) });
    const deleted: string[] = []; const failed: string[] = [];
    const queue = [...fileIds];
    const isRetryable = (e: any) => {
      const code = e?.code || e?.response?.status;
      const reason = e?.errors?.[0]?.reason || '';
      return code === 429 || code >= 500 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded';
    };
    const worker = async () => {
      for (;;) {
        const fileId = queue.shift(); if (!fileId) return;
        let ok = false;
        for (let attempt = 0; attempt < 4 && !ok; attempt++) {
          try { if (permanent) await drive.files.delete({ fileId }); else await drive.files.update({ fileId, requestBody: { trashed: true } }); ok = true; }
          catch (e: any) {
            if (e?.code === 404) { ok = true; break; } // already gone
            if (!isRetryable(e) || attempt === 3) break;
            await new Promise(r => setTimeout(r, 500 * 2 ** attempt + Math.random() * 300));
          }
        }
        (ok ? deleted : failed).push(fileId);
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, fileIds.length) }, worker));
    if (permanent) await Promise.all(deleted.map(fid => db.collection('vaultItems').doc(`${req.user!.id}_${req.params.id}_${fid}`).delete().catch(() => {})));
    res.json({ success: true, deleted, failed, permanent });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to delete files');
  }
});

// Permanent delete (used by trash auto-delete)
router.delete('/:id/files/:fileId/permanent', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    await drive.files.delete({ fileId: req.params.fileId });
    res.json({ success: true });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to permanently delete file');
  }
});

// Restore a file from trash
router.post('/:id/files/:fileId/restore', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, driveDoc, driveDoc.data()!) });
    await drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: false } });
    res.json({ success: true });
  } catch (error: any) { await sendDriveError(res, error, driveDoc, 'Failed to restore file'); }
});

// Empty one drive's trash permanently (Google Drive emptyTrash)
router.post('/:id/trash/empty', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, driveDoc, driveDoc.data()!) });
    await drive.files.emptyTrash();
    res.json({ success: true });
  } catch (error: any) { await sendDriveError(res, error, driveDoc, 'Failed to empty trash'); }
});

// 10. Rename a file
router.patch('/:id/files/:fileId/rename', requireAuth, async (req: AuthRequest, res) => {
  const { name } = req.body;
  if (typeof name!=='string'||!name.trim()||name.length>255) return res.status(400).json({ error: 'New name is required' });

  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    await drive.files.update({ fileId: req.params.fileId, requestBody: { name } });
    res.json({ success: true });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to rename file');
  }
});

// 10b. Star / unstar a file
router.patch('/:id/files/:fileId/star', requireAuth, async (req: AuthRequest, res) => {
  const starred = req.body?.starred === true;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    await drive.files.update({ fileId: req.params.fileId, requestBody: { starred } });
    res.json({ success: true, starred });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to update star');
  }
});


// Copy / move / details (file-manager actions)
async function ownedDrive(req: AuthRequest, id: string) {
  const doc = await getDriveDocCached(id);
  if (!doc.exists || doc.data()!.user_id !== req.user!.id) return null;
  return { doc, record: doc.data()!, drive: google.drive({ version: 'v3', auth: getDriveAuth(req, doc, doc.data()!) }) };
}
router.get('/:id/files/:fileId/details', requireAuth, async (req: AuthRequest, res) => {
  if (!(await vaultGuard(req, res, req.params.id, req.params.fileId))) return;
  const src = await ownedDrive(req, req.params.id);
  if (!src) return res.status(404).json({ error: 'Drive not found' });
  try {
    const r = await src.drive.files.get({ fileId: req.params.fileId, fields: 'id,name,mimeType,size,createdTime,modifiedTime,starred,trashed,parents,webViewLink,owners(displayName,emailAddress),lastModifyingUser(displayName),md5Checksum,version,shared' });
    res.json({ file: r.data });
  } catch (error: any) { await sendDriveError(res, error, src.doc, 'Failed to load details'); }
});
router.post('/:id/files/:fileId/copy', requireAuth, async (req: AuthRequest, res) => {
  const { destDriveId, destFolderId = 'root', move = false } = req.body || {};
  if (typeof destDriveId !== 'string' || (destFolderId !== 'root' && !validDriveId(destFolderId))) return res.status(400).json({ error: 'Invalid destination' });
  const src = await ownedDrive(req, req.params.id);
  const dst = await ownedDrive(req, destDriveId);
  if (!src || !dst) return res.status(404).json({ error: 'Drive not found' });
  try {
    const meta = (await src.drive.files.get({ fileId: req.params.fileId, fields: 'id,name,mimeType,parents,size' })).data;
    if (meta.mimeType === 'application/vnd.google-apps.folder') return res.status(400).json({ error: 'Folders cannot be copied or moved yet — open the folder and select its files.' });
    let created: any;
    if (destDriveId === req.params.id && !move) {
      created = (await src.drive.files.copy({ fileId: req.params.fileId, requestBody: { name: meta.name, parents: [destFolderId] }, fields: 'id,name' })).data;
    } else if (destDriveId === req.params.id && move) {
      const prev = (meta.parents || []).join(',');
      created = (await src.drive.files.update({ fileId: req.params.fileId, addParents: destFolderId, removeParents: prev || undefined, fields: 'id,name,parents' })).data;
    } else {
      if (Number(meta.size || 0) > 500 * 1024 * 1024) return res.status(400).json({ error: 'Cross-drive copy is limited to 500 MB per file.' });
      const dl: any = await src.drive.files.get({ fileId: req.params.fileId, alt: 'media' }, { responseType: 'stream' });
      created = (await dst.drive.files.create({ requestBody: { name: meta.name, parents: [destFolderId] }, media: { mimeType: meta.mimeType || 'application/octet-stream', body: dl.data }, fields: 'id,name' })).data;
      if (move) await src.drive.files.update({ fileId: req.params.fileId, requestBody: { trashed: true } });
    }
    res.json({ success: true, file: created, moved: !!move });
  } catch (error: any) { await sendDriveError(res, error, src.doc, move ? 'Failed to move file' : 'Failed to copy file'); }
});

// 11. Create folder
router.post('/:id/folders', requireAuth, async (req: AuthRequest, res) => {
  const { name, parentId = 'root' } = req.body;
  if (typeof name!=='string'||!name.trim()||name.length>255||!validDriveId(parentId)) return res.status(400).json({ error: 'Folder name is required' });

  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    const response = await drive.files.create({
      requestBody: { name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
      fields: 'id, name, mimeType, modifiedTime'
    });

    res.json({ success: true, folder: response.data });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to create folder');
  }
});

// 12. Download a file
router.get('/:id/files/:fileId/download', requireAuth, async (req: AuthRequest, res) => {
  if (!(await vaultGuard(req, res, req.params.id, req.params.fileId))) return;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    const file = await drive.files.get({ fileId: req.params.fileId, fields: 'name, mimeType' });

    if (file.data.mimeType?.includes('application/vnd.google-apps.')) {
      return res.status(400).json({ error: 'Cannot directly download Google Workspace documents. Please open them in Drive.' });
    }

    res.setHeader('Content-Disposition', contentDisposition(file.data.name || 'file'));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const response = await drive.files.get({ fileId: req.params.fileId, alt: 'media' }, { responseType: 'stream' });

    response.data
      .on('end', () => {})
      .on('error', (err: any) => {
        console.error('Error downloading file:', err);
        if (!res.headersSent) res.status(500).end();
      })
      .pipe(res);

  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to download file');
  }
});

// 12b. Stream a file inline — used for in-app image/video preview so the
// browser never has to open a drive.google.com link directly (which, on a
// phone signed into multiple Google accounts, pops the account-chooser
// instead of just showing the file). Exact Range/206 handling; ?compat=1
// asks for Google's transcoded H.264 rendition (HEVC phone videos).
router.get('/:id/files/:fileId/stream', requireAuth, async (req: AuthRequest, res) => {
  if (!(await vaultGuard(req, res, req.params.id, req.params.fileId))) return;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    const file = await drive.files.get({ fileId: req.params.fileId, fields: 'name, mimeType, size', supportsAllDrives: true });
    if (file.data.mimeType?.includes('application/vnd.google-apps.')) {
      return res.status(400).json({ error: 'Cannot stream Google Workspace documents.' });
    }
    const mime = effectiveMime(file.data.mimeType || 'application/octet-stream', file.data.name || undefined);
    const size = Number(file.data.size || 0);
    const safeInline = isSafeInlineMime(mime);
    const parsed = parseByteRange(req.headers.range, size);
    if (parsed === 'invalid') { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
    const range = parsed as ByteRange | null;
    if (req.query.compat === '1' && mime.startsWith('video/')) {
      // Compat rendition has its own size; range must be re-clamped to it,
      // so fetch un-ranged metadata first via a 0-0 probe inside the helper
      // by passing the requested range only when it fits the original size
      // is wrong — instead request the window and let proxyMedia slice a
      // 200, or clamp below once size is known.
      const compat = await fetchCompatVideo(oauth2Client, req.params.id, req.params.fileId, range, abort.signal).catch(() => null);
      if (compat) {
        const cRange = range ? (range.start < compat.size ? { start: range.start, end: Math.min(range.end, compat.size - 1) } : null) : null;
        if (range && !cRange) { try { await compat.response.body?.cancel(); } catch {} res.setHeader('Content-Range', `bytes */${compat.size}`); return res.status(416).end(); }
        return await proxyMedia(req, res, compat.response, { size: compat.size, mime: compat.mime, name: file.data.name || 'video.mp4', inline: true, range: cRange, source: 'google-transcoded' });
      }
      // No transcoded rendition available: fall through to original bytes.
    }
    const upstream = await fetchDriveOriginal(oauth2Client, req.params.fileId, range, abort.signal);
    if (!upstream.ok && upstream.status !== 206) {
      const status = upstream.status === 404 ? 404 : upstream.status === 403 ? 403 : 502;
      try { await upstream.body?.cancel(); } catch {}
      return res.status(status).json({ error: 'Could not stream this file from Google Drive.' });
    }
    return await proxyMedia(req, res, upstream, { size, mime, name: file.data.name || 'file', inline: safeInline, range, source: 'drive-original' });
  } catch (error: any) {
    if (abort.signal.aborted || (res as any).destroyed) return;
    await sendDriveError(res, error, driveDoc, 'Failed to stream file');
  }
});

// 12c. Thumbnail proxy - Google thumbnail service converts HEIC/HEIF to JPEG.
router.get('/:id/files/:fileId/thumbnail', requireAuth, async (req: AuthRequest, res) => {
  if (!(await vaultGuard(req, res, req.params.id, req.params.fileId))) return;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    const file = await drive.files.get({ fileId: req.params.fileId, fields: 'thumbnailLink,mimeType,modifiedTime,size' });
    const link = file.data.thumbnailLink;
    if (!link) return res.status(404).json({ error: 'No thumbnail available' });
    const size = Math.min(2048, Math.max(64, parseInt(String(req.query.size || '400'), 10) || 400));
    let parsed: URL; try { parsed = new URL(link); } catch { return res.status(502).json({ error: 'Invalid thumbnail link' }); }
    if (parsed.protocol !== 'https:' || !/(^|\.)googleusercontent\.com$/.test(parsed.hostname)) return res.status(502).json({ error: 'Invalid thumbnail host' });
    const url = link.replace(/=s\d+(-c)?$/, `=s${size}`);
    const headers = await oauth2Client.getRequestHeaders(url);
    const upstream = await fetch(url, { headers: headers as any });
    if (!upstream.ok) return res.status(502).json({ error: 'Thumbnail fetch failed' });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const ct = upstream.headers.get('content-type') || 'image/jpeg'; if(!ct.startsWith('image/')||buf.length>10*1024*1024) return res.status(502).json({error:'Invalid thumbnail'});
    const etag = `"thumb-${req.params.fileId}-${size}-${file.data.modifiedTime || ''}-${file.data.size || ''}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Content-Type', ct);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control', 'private, max-age=604800, stale-while-revalidate=86400');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to load thumbnail');
  }
});


const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (buf: Buffer) => { let c = -1; for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff]; return (c ^ -1) >>> 0; };
// ---- Share links (expiry + optional password) ----
const hashPw = (pw: string, salt: string) => crypto.createHash('sha256').update(salt + ':' + pw).digest('hex');
router.post('/:id/files/:fileId/share', requireAuth, async (req: AuthRequest, res) => {
  if (!validDriveId(req.params.fileId)) return res.status(400).json({ error: 'Invalid file' });
  if (!(await vaultGuard(req, res, req.params.id, req.params.fileId))) return;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  const days = Math.min(365, Math.max(1, parseInt(String(req.body?.days || 7), 10) || 7));
  const password = typeof req.body?.password === 'string' && req.body.password ? String(req.body.password).slice(0, 100) : '';
  const token = crypto.randomBytes(24).toString('base64url');
  const salt = crypto.randomBytes(8).toString('hex');
  await db.collection('shareLinks').doc(sha256(token)).set({
    user_id: req.user!.id, driveId: req.params.id, fileId: req.params.fileId,
    name: String(req.body?.name || 'Shared file').slice(0, 300),
    expiresAt: new Date(Date.now() + days * 86400000).toISOString(),
    pwHash: password ? hashPw(password, salt) : '', salt, createdAt: new Date().toISOString(),
  });
  res.json({ url: `${APP_URL}/s/${token}`, expiresInDays: days });
});
async function loadShare(req: express.Request, res: express.Response) {
  const doc = await db.collection('shareLinks').doc(sha256(String(req.params.token || ''))).get();
  if (!doc.exists) { res.status(404).json({ error: 'Link not found or no longer active' }); return null; }
  const sh: any = doc.data();
  if (new Date(sh.expiresAt).getTime() < Date.now()) { res.status(410).json({ error: 'This link has expired' }); return null; }
  if (sh.pwHash) {
    // Body only — passwords must never travel in URLs (logs/history).
    // The frontend already sends it in the POST body for meta + download.
    const pw = typeof req.body?.password === 'string' ? req.body.password : '';
    const given = Buffer.from(hashPw(pw, sh.salt));
    const expected = Buffer.from(String(sh.pwHash));
    const ok = !!pw && given.length === expected.length && crypto.timingSafeEqual(given, expected);
    if (!ok) { res.status(401).json({ error: 'Password required', needsPassword: true }); return null; }
  }
  return sh;
}
const sharePreviewToken = (token: string) => {
  const exp = Date.now() + 3600000;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`share-preview:${sha256(token)}:${exp}`).digest('base64url');
  return `${exp}.${sig}`;
};
const validSharePreviewToken = (token: string, pt: string) => {
  const [exp, sig] = String(pt || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`share-preview:${sha256(token)}:${exp}`).digest('base64url');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
};
async function shareDrive(sh: any) {
  const driveDoc = await db.collection('drives').doc(sh.driveId).get();
  if (!driveDoc.exists) return null;
  const auth = getDriveAuth({} as any, driveDoc, driveDoc.data()!); const drive: any = google.drive({ version: 'v3', auth }); drive.authClient = auth; return drive;
}
// A shared file must be the shared file itself, or (for a shared folder) a
// direct child of that folder. Nothing else is reachable through the link.
async function resolveSharedFile(drive: any, sh: any, requestedId?: string) {
  const meta = await drive.files.get({ fileId: sh.fileId, fields: 'id,name,mimeType,size,modifiedTime,thumbnailLink' });
  const isFolder = meta.data.mimeType === 'application/vnd.google-apps.folder';
  if (!requestedId || requestedId === sh.fileId) return { meta: meta.data, isFolder };
  if (!validDriveId(requestedId)) return null;
  if (!isFolder) return null;
  const child = await drive.files.get({ fileId: requestedId, fields: 'id,name,mimeType,size,modifiedTime,thumbnailLink,parents' });
  if (!(child.data.parents || []).includes(sh.fileId)) return null;
  return { meta: child.data, isFolder: false };
}
router.post('/share/:token', rateLimit({ windowMs: 600000, max: 60 }), async (req, res) => {
  const sh = await loadShare(req, res); if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: 'Drive not found' });
    const resolved = await resolveSharedFile(drive, sh);
    if (!resolved) return res.status(404).json({ error: 'File not found' });
    const { meta, isFolder } = resolved;
    let files: any[] = [];
    if (isFolder) {
      const list = await drive.files.list({
        q: `'${sh.fileId}' in parents and trashed = false`,
        fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink)', pageSize: 200,
        orderBy: 'folder,name',
      });
      files = (list.data.files || []).map((f: any) => ({
        id: f.id, name: f.name, mimeType: f.mimeType, size: Number(f.size || 0),
        modifiedTime: f.modifiedTime, isFolder: f.mimeType === 'application/vnd.google-apps.folder',
        hasThumbnail: !!f.thumbnailLink,
      }));
    }
    res.json({
      name: meta.name || sh.name, expiresAt: sh.expiresAt, isFolder,
      mimeType: meta.mimeType, size: Number(meta.size || 0), modifiedTime: meta.modifiedTime,
      hasThumbnail: !!meta.thumbnailLink, files,
      previewToken: sharePreviewToken(String(req.params.token)),
    });
  } catch (e) { console.error('share meta', e); res.status(500).json({ error: 'Could not open this link' }); }
});
async function loadShareForPreview(req: express.Request, res: express.Response) {
  // Preview GETs (img/video src) cannot POST a password, so they use the
  // short-lived signed preview token issued after password verification.
  const doc = await db.collection('shareLinks').doc(sha256(String(req.params.token || ''))).get();
  if (!doc.exists) { res.status(404).json({ error: 'Link not found or no longer active' }); return null; }
  const sh: any = doc.data();
  if (new Date(sh.expiresAt).getTime() < Date.now()) { res.status(410).json({ error: 'This link has expired' }); return null; }
  if (sh.pwHash && !validSharePreviewToken(String(req.params.token), String(req.query.pt || ''))) {
    res.status(401).json({ error: 'Password required', needsPassword: true }); return null;
  }
  return sh;
}
router.get('/share/:token/preview', rateLimit({ windowMs: 600000, max: 300 }), async (req, res) => {
  const sh = await loadShareForPreview(req, res); if (!sh) return;
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: 'Drive not found' });
    const resolved = await resolveSharedFile(drive, sh, String(req.query.f || '') || undefined);
    if (!resolved || resolved.isFolder) return res.status(404).json({ error: 'File not found' });
    const mime = effectiveMime(resolved.meta.mimeType || 'application/octet-stream', resolved.meta.name || sh.name);
    if (mime.includes('application/vnd.google-apps.')) return res.status(400).json({ error: 'Preview is not available for this file type' });
    const safeInline = isSafeInlineMime(mime);
    const size = Number(resolved.meta.size || 0);
    const parsed = parseByteRange(req.headers.range, size);
    if (parsed === 'invalid') { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
    const range = parsed as ByteRange | null;
    if (req.query.compat === '1' && mime.startsWith('video/')) {
      const compat = await fetchCompatVideo(drive.authClient, sh.driveId, resolved.meta.id, range, abort.signal).catch(() => null);
      if (compat) {
        const cRange = range ? (range.start < compat.size ? { start: range.start, end: Math.min(range.end, compat.size - 1) } : null) : null;
        if (range && !cRange) { try { await compat.response.body?.cancel(); } catch {} res.setHeader('Content-Range', `bytes */${compat.size}`); return res.status(416).end(); }
        return await proxyMedia(req, res, compat.response, { size: compat.size, mime: compat.mime, name: resolved.meta.name || sh.name, inline: true, range: cRange, source: 'google-transcoded' });
      }
    }
    const upstream = await fetchDriveOriginal(drive.authClient, resolved.meta.id, range, abort.signal);
    if (!upstream.ok && upstream.status !== 206) { try { await upstream.body?.cancel(); } catch {} return res.status(502).json({ error: 'Preview failed' }); }
    return await proxyMedia(req, res, upstream, { size, mime, name: resolved.meta.name || sh.name, inline: safeInline, range, source: 'drive-original' });
  } catch (e) { if (!abort.signal.aborted) { console.error('share preview', e); if (!res.headersSent) res.status(500).json({ error: 'Preview failed' }); } }
});
router.get('/share/:token/thumb', rateLimit({ windowMs: 600000, max: 300 }), async (req, res) => {
  const sh = await loadShareForPreview(req, res); if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: 'Drive not found' });
    const resolved = await resolveSharedFile(drive, sh, String(req.query.f || '') || undefined);
    const link = resolved?.meta?.thumbnailLink;
    if (!link) return res.status(404).json({ error: 'No thumbnail available' });
    const size = Math.min(1024, Math.max(64, parseInt(String(req.query.size || '400'), 10) || 400));
    const url = String(link).replace(/=s\d+(-c)?$/, `=s${size}`);
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !/(^|\.)googleusercontent\.com$/.test(parsed.hostname)) return res.status(502).json({ error: 'Invalid thumbnail host' });
    const upstream = await fetch(url);
    if (!upstream.ok) return res.status(502).json({ error: 'Thumbnail fetch failed' });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (e) { console.error('share thumb', e); if (!res.headersSent) res.status(500).json({ error: 'Thumbnail failed' }); }
});
router.post('/share/:token/download', rateLimit({ windowMs: 600000, max: 60 }), async (req, res) => {
  const sh = await loadShare(req, res); if (!sh) return;
  try {
    const drive = await shareDrive(sh);
    if (!drive) return res.status(404).json({ error: 'Drive not found' });
    const resolved = await resolveSharedFile(drive, sh, String(req.body?.fileId || '') || undefined);
    if (!resolved) return res.status(404).json({ error: 'File not found' });
    if (resolved.isFolder) {
      // Shared folder, no specific file: download everything as ZIP.
      const list = await drive.files.list({ q: `'${sh.fileId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`, fields: 'files(id,name,size,mimeType)', pageSize: 200 });
      const files = (list.data.files || []).filter((f: any) => !String(f.mimeType).includes('google-apps')).slice(0, 200);
      const total = files.reduce((a: number, f: any) => a + Number(f.size || 0), 0);
      if (!files.length) return res.status(404).json({ error: 'Folder is empty' });
      if (total > 500 * 1024 * 1024) return res.status(413).json({ error: 'Folder is larger than 500 MB — download files one by one' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', contentDisposition(`${resolved.meta.name || 'folder'}.zip`));
      const central: Buffer[] = []; let offset = 0;
      for (const f of files) {
        const r = await drive.files.get({ fileId: f.id!, alt: 'media' }, { responseType: 'arraybuffer' });
        const data = Buffer.from(r.data as ArrayBuffer);
        const name = Buffer.from(String(f.name || 'file').replace(/[\\/:*?"<>|]/g, '_'));
        const crc = crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
        local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        res.write(local); res.write(name); res.write(data);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
        cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
        cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
        central.push(cen, name);
        offset += 30 + name.length + data.length;
      }
      const cenBuf = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
      end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
      res.write(cenBuf); res.end(end);
      return;
    }
    res.setHeader('Content-Type', resolved.meta.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(resolved.meta.name || sh.name));
    if (Number(resolved.meta.size) > 0) res.setHeader('Content-Length', String(Number(resolved.meta.size)));
    const r = await drive.files.get({ fileId: resolved.meta.id, alt: 'media' }, { responseType: 'stream' });
    r.data.on('error', () => { if (!res.headersSent) res.status(500).end(); }).pipe(res);
  } catch (e) { console.error('share download', e); if (!res.headersSent) res.status(500).json({ error: 'Download failed' }); }
});

// ---- Folder ZIP download (store-only zip, streamed) ----
router.get('/:id/folders/:folderId/zip', requireAuth, async (req: AuthRequest, res) => {
  if (!validDriveId(req.params.folderId)) return res.status(400).json({ error: 'Invalid folder' });
  if (!(await vaultGuard(req, res, req.params.id, req.params.folderId))) return;
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists || driveDoc.data()!.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });
  try {
    const drive = google.drive({ version: 'v3', auth: getDriveAuth(req, driveDoc, driveDoc.data()!) });
    const list = await drive.files.list({ q: `'${req.params.folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`, fields: 'files(id,name,size,mimeType)', pageSize: 200 });
    const files = (list.data.files || []).filter(f => !String(f.mimeType).includes('google-apps')).slice(0, 200);
    const total = files.reduce((a, f) => a + Number(f.size || 0), 0);
    if (!files.length) return res.status(404).json({ error: 'Folder is empty' });
    if (total > 500 * 1024 * 1024) return res.status(413).json({ error: 'Folder is larger than 500 MB — download it in smaller parts' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', contentDisposition('folder.zip'));
    const central: Buffer[] = []; let offset = 0;
    for (const f of files) {
      const r = await drive.files.get({ fileId: f.id!, alt: 'media' }, { responseType: 'arraybuffer' });
      const data = Buffer.from(r.data as ArrayBuffer);
      const name = Buffer.from(String(f.name || 'file').replace(/[\\/:*?"<>|]/g, '_'));
      const crc = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
      local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      res.write(local); res.write(name); res.write(data);
      const cen = Buffer.alloc(46);
      cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
      cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
      cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
      central.push(cen, name);
      offset += 30 + name.length + data.length;
    }
    const cenBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
    res.write(cenBuf); res.end(end);
  } catch (e) { console.error('zip', e); if (!res.headersSent) res.status(500).json({ error: 'Could not create ZIP' }); else res.end(); }
});

// 13. Disconnect Drive
router.delete('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const driveDoc = await getDriveDocCached(req.params.id);
    if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
    const driveRecord = driveDoc.data()!;
    if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });

    // Snapshot for history: refresh quota + count files while token still works.
    let usedSpace = driveRecord.used_space || 0, totalSpace = driveRecord.total_space || 0;
    let fileCount: number | null = null;
    try {
      const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);
      const drive = google.drive({ version: 'v3', auth: oauth2Client });
      try {
        const about = await drive.about.get({ fields: 'storageQuota' });
        totalSpace = parseInt(about.data.storageQuota?.limit || String(totalSpace), 10);
        usedSpace = parseInt(about.data.storageQuota?.usage || String(usedSpace), 10);
      } catch { /* keep stored quota */ }
      let count = 0, pageToken: string | undefined;
      do {
        const list: any = await drive.files.list({ q: 'trashed = false', fields: 'nextPageToken,files(id)', pageSize: 1000, pageToken });
        count += (list.data.files || []).length;
        pageToken = list.data.nextPageToken || undefined;
      } while (pageToken && count < 50000);
      fileCount = count;
    } catch { /* token may be dead; history still saved with stored data */ }
    const historyRef = db.collection('driveHistory').doc();
    const history = {
      id: historyRef.id, user_id: req.user!.id, provider: driveRecord.provider || 'google',
      provider_account_id: driveRecord.provider_account_id || null,
      email: driveRecord.email || '', name: driveRecord.name || '', avatar_url: driveRecord.avatar_url || null,
      used_space: usedSpace, total_space: totalSpace, file_count: fileCount,
      connected_at: driveRecord.created_at || driveRecord.last_sync || null,
      last_sync: driveRecord.last_sync || null,
      disconnected_at: new Date().toISOString(),
    };
    await historyRef.set(history);
    driveDocCache.delete(req.params.id);
    await driveDoc.ref.delete();
    res.json({ success: true, history: sanitizeHistory(history, historyRef.id) });
  } catch (error) {
    console.error('Error disconnecting drive:', error);
    res.status(500).json({ error: 'Failed to disconnect drive' });
  }
});

// 14. Refresh Drive Quota
router.post('/:id/sync', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  let driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });


  if (driveRecord.provider !== 'google') {
    return res.status(400).json({ error: 'Unsupported provider' });
  }

  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);

    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    const about = await drive.about.get({ fields: 'storageQuota' });

    const quota = about.data.storageQuota;
    const totalSpace = parseInt(quota?.limit || '0', 10);
    const usedSpace = parseInt(quota?.usage || '0', 10);

    const updateData: any = {
      used_space: usedSpace,
      total_space: totalSpace,
      last_sync: new Date().toISOString(),
      status: 'healthy'
    };

    const newCredentials = oauth2Client.credentials;
    if (newCredentials.access_token) updateData.access_token = encryptToken(newCredentials.access_token);
    if (newCredentials.refresh_token) updateData.refresh_token = encryptToken(newCredentials.refresh_token);
    if (newCredentials.expiry_date) updateData.expires_at = new Date(newCredentials.expiry_date).toISOString();

    await driveDoc.ref.update(updateData);
    driveRecord = { ...driveRecord, ...updateData };

    res.json({ success: true, drive: sanitizeDrive(driveRecord, driveDoc.id) });
  } catch (error: any) {
    await driveDoc.ref.update({ status: 'error' });
    if (isInvalidGrant(error)) return sendDriveError(res, error, driveDoc, 'Failed to sync drive');
    console.error('Error syncing drive:', error);
    res.status(500).json({ error: 'Failed to sync drive', status: 'error' });
  }
});

// 15. List Files
router.get('/:id/files', requireAuth, async (req: AuthRequest, res) => {
  const driveDoc = await getDriveDocCached(req.params.id);
  if (!driveDoc.exists) return res.status(404).json({ error: 'Drive not found' });
  const driveRecord = driveDoc.data()!;
  if (driveRecord.user_id !== req.user!.id) return res.status(404).json({ error: 'Drive not found' });

  const folderId = validDriveId(req.query.folderId || 'root') ? String(req.query.folderId || 'root') : 'root';
  if (folderId !== 'root' && !(await vaultGuard(req, res, req.params.id, folderId))) return;
  const pageToken = typeof req.query.pageToken==='string' && req.query.pageToken.length<500 ? req.query.pageToken : undefined;
  const sortBy = ['name','date','size','type'].includes(String(req.query.sortBy)) ? String(req.query.sortBy) : 'name';
  const sortDir = req.query.sortDir==='desc' ? 'desc' : 'asc';
  const filter = ['all','images','videos','documents','audio','archives','other'].includes(String(req.query.filter)) ? String(req.query.filter) : 'all';


  if (driveRecord.provider !== 'google') return res.status(400).json({ error: 'Unsupported provider' });

  try {
    const oauth2Client = getDriveAuth(req, driveDoc, driveRecord);

    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    let q = `'${folderId}' in parents and trashed = false`;
    if (filter === 'images') q += ` and mimeType contains 'image/'`;
    else if (filter === 'videos') q += ` and mimeType contains 'video/'`;
    else if (filter === 'documents') q += ` and (mimeType contains 'application/vnd.google-apps.document' or mimeType contains 'application/pdf' or mimeType contains 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')`;
    else if (filter === 'audio') q += ` and mimeType contains 'audio/'`;
    else if (filter === 'archives') q += ` and (mimeType contains 'application/zip' or mimeType contains 'application/x-rar-compressed' or mimeType contains 'application/x-tar')`;
    else if (filter === 'other') q += ` and not mimeType contains 'image/' and not mimeType contains 'video/' and not mimeType contains 'audio/' and not mimeType contains 'application/vnd.google-apps.folder'`;

    let orderBy = 'folder,name';
    if (sortBy === 'name') orderBy = `folder,name ${sortDir}`;
    if (sortBy === 'date') orderBy = `folder,modifiedTime ${sortDir}`;
    if (sortBy === 'size') orderBy = `folder,quotaBytesUsed ${sortDir}`;
    if (sortBy === 'type') orderBy = `folder,mimeType ${sortDir},name asc`;

    const response = await drive.files.list({
      q,
      orderBy,
      pageSize: 50,
      pageToken: pageToken as string,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, iconLink, thumbnailLink, owners, parents, webViewLink, webContentLink)'
    });

    if (driveRecord.status === 'error') await driveDoc.ref.update({ status: 'healthy' });
    let listedFiles = response.data.files || [];
    if (!validVaultToken(req.user!.id, vaultTokenOf(req))) {
      const hidden = await hiddenVaultSet(req);
      if (hidden.size) listedFiles = listedFiles.filter(f => !hidden.has(vaultKey(req.params.id, f.id!)));
    }
    res.json({
      files: listedFiles,
      nextPageToken: response.data.nextPageToken
    });
  } catch (error: any) {
    await sendDriveError(res, error, driveDoc, 'Failed to list files');
  }
});

export default router;
