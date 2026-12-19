/**
 * MyCloudHub transactional email — free providers only.
 *
 * Deliverability rules baked in here:
 * - The visible From name is always exactly "MyCloudHub".
 * - With Gmail SMTP the From address is forced to the authenticated
 *   SMTP_USER. Sending as a different address/domain through Gmail breaks
 *   SPF/DKIM/DMARC alignment and is a common Spam-folder cause. Google
 *   signs gmail.com mail itself; you cannot publish SPF/DKIM/DMARC records
 *   for gmail.com.
 * - With Resend, EMAIL_FROM must be on a domain verified in Resend so its
 *   DKIM/SPF records align with the From domain (see
 *   docs/EMAIL-DELIVERABILITY.md).
 * - Every message has a matching plain-text part with the full link/code,
 *   a same-domain Reply-To, a stable Message-ID and auto-generated headers.
 */
import nodemailer from 'nodemailer';
import crypto from 'crypto';

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS));
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const addressOf = (value?: string) => {
  const raw = String(value || '').trim();
  const angled = raw.match(/<([^<>]+)>/);
  const address = (angled ? angled[1] : raw).trim().toLowerCase();
  return EMAIL_RE.test(address) ? address : '';
};
const domainOf = (address: string) => address.split('@')[1] || 'localhost';

function senderAddress(): string {
  if (process.env.RESEND_API_KEY) {
    return addressOf(process.env.EMAIL_FROM) || 'onboarding@resend.dev';
  }
  // Gmail rewrites/penalises a mismatched From. Keep envelope, header From
  // and the authenticated account identical so Google's SPF + DKIM align.
  return addressOf(process.env.SMTP_USER);
}

function replyToAddress(from: string): string {
  const configured = addressOf(process.env.EMAIL_REPLY_TO);
  // A Reply-To on the same domain as From looks consistent to filters and
  // recipients. Ignore cross-domain values instead of silently using them.
  if (configured && domainOf(configured) === domainOf(from)) return configured;
  return from;
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safeName = (name: string) => (name || 'there').replace(/[<>&"]/g, '').trim() || 'there';
const safeUrl = (url: string) => /^https?:\/\//i.test(url) ? url : '';

export async function sendEmail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  const from = senderAddress();
  if (!from) return false;
  const replyTo = replyToAddress(from);
  const messageId = `<${crypto.randomUUID()}@${domainOf(from)}>`;
  const headers = {
    'Message-ID': messageId,
    'Auto-Submitted': 'auto-generated',
    'X-Auto-Response-Suppress': 'All',
    'X-Entity-Ref-ID': `mycloudhub-${crypto.randomUUID()}`,
  };

  // 1) Resend free tier via fetch. Domain verification in Resend is what
  // provides aligned DKIM/SPF; EMAIL_FROM must use that verified domain.
  if (process.env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `MyCloudHub <${from}>`,
        to: [to],
        reply_to: replyTo,
        subject,
        html,
        text,
        headers,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Resend email failed (${res.status}): ${body.slice(0, 200)}`);
    }
    return true;
  }

  // 2) Gmail SMTP with App Password (free). Google applies its own DKIM
  // signature for gmail.com; optional DKIM_* settings below are only for a
  // custom-domain SMTP account whose DNS you control.
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const port = Number(process.env.SMTP_PORT || 465);
    const dkimDomain = String(process.env.DKIM_DOMAIN_NAME || '').trim().toLowerCase();
    const dkim = dkimDomain && process.env.DKIM_SELECTOR && process.env.DKIM_PRIVATE_KEY
      && (domainOf(from) === dkimDomain || domainOf(from).endsWith(`.${dkimDomain}`))
      ? {
          domainName: dkimDomain,
          keySelector: process.env.DKIM_SELECTOR,
          privateKey: process.env.DKIM_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }
      : undefined;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      ...(dkim ? { dkim } : {}),
    });
    await transporter.sendMail({
      from: { name: 'MyCloudHub', address: from },
      sender: from,
      envelope: { from, to },
      replyTo,
      to,
      subject,
      html,
      text,
      messageId,
      headers,
    });
    return true;
  }

  return false; // not configured
}

function shell(title: string, preheader: string, body: string, appUrl: string, replyHint: string) {
  const home = safeUrl(appUrl);
  const logo = home ? `<a href="${escapeHtml(home)}" style="text-decoration:none;color:#0f1e4d;">
      <img src="${escapeHtml(home)}/logo-icon.png" alt="MyCloudHub" width="64" style="display:block;margin:0 auto 10px;border:0;">
      <span style="font-size:25px;font-weight:800;">MyCloud<span style="color:#6d28d9;">Hub</span></span></a>`
    : '<span style="font-size:25px;font-weight:800;color:#0f1e4d;">MyCloudHub</span>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#eef1ff;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1ff;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#ffffff;border-radius:24px;overflow:hidden;">
<tr><td style="padding:28px 32px 8px;text-align:center;">${logo}
<div style="font-size:11px;letter-spacing:2px;color:#64748b;margin-top:6px;">STORE · SYNC · ACCESS ANYWHERE</div></td></tr>
<tr><td style="padding:20px 32px 8px;color:#1e293b;font-size:15px;line-height:1.65;">${body}</td></tr>
<tr><td style="padding:18px 32px 26px;text-align:center;font-size:12px;line-height:1.6;color:#64748b;">
${home ? `<a href="${escapeHtml(home)}" style="color:#4f46e5;">${escapeHtml(home.replace(/^https?:\/\//, ''))}</a><br>` : ''}
${escapeHtml(replyHint)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function passwordResetEmail(name: string, resetUrl: string, appUrl: string) {
  const who = safeName(name);
  const subject = 'Reset your MyCloudHub password';
  const text = [
    `Hi ${who},`,
    '',
    'We received a request to reset the password for your MyCloudHub account.',
    '',
    'Open this link to choose a new password:',
    resetUrl,
    '',
    'The link is valid for 1 hour and can be used only once.',
    '',
    'If you did not request this, ignore this email. Your password will not change.',
    '',
    `MyCloudHub: ${appUrl}`,
    'Questions? Reply to this email.',
  ].join('\n');
  const body = `
<p style="margin:0 0 12px;">Hi <strong>${escapeHtml(who)}</strong>,</p>
<p style="margin:0 0 12px;">We received a request to reset the password for your MyCloudHub account.</p>
<p style="margin:0 0 20px;color:#475569;">Tap the button below to choose a new password. The link is valid for <strong>1 hour</strong> and can be used only <strong>once</strong>.</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td style="border-radius:999px;background:#4f46e5;">
<a href="${escapeHtml(resetUrl)}" style="display:inline-block;padding:14px 34px;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;border-radius:999px;">Reset password</a>
</td></tr></table>
<p style="margin:22px 0 6px;font-size:13px;color:#64748b;">If the button does not work, copy and paste this link into your browser:</p>
<p style="margin:0 0 18px;font-size:12px;word-break:break-all;"><a href="${escapeHtml(resetUrl)}" style="color:#4f46e5;">${escapeHtml(resetUrl)}</a></p>
<p style="margin:0;font-size:13px;color:#64748b;">If you did not request this, ignore this email. Your password will not change.</p>`;
  return {
    subject,
    text,
    html: shell(subject, 'Your MyCloudHub password reset link is valid for 1 hour.', body, appUrl, 'Questions? Reply to this email.'),
  };
}

export function otpEmail(name: string, otp: string, appUrl = '') {
  const who = safeName(name);
  const subject = 'Your MyCloudHub verification code';
  const text = [
    `Hi ${who},`,
    '',
    `Your MyCloudHub verification code is: ${otp}`,
    '',
    'Enter this code on the MyCloudHub website to create your account.',
    'The code is valid for 10 minutes. Do not share it with anyone.',
    '',
    'If you did not request this code, ignore this email.',
    ...(appUrl ? ['', `MyCloudHub: ${appUrl}`] : []),
    'Questions? Reply to this email.',
  ].join('\n');
  const body = `
<p style="margin:0 0 12px;">Hi <strong>${escapeHtml(who)}</strong>,</p>
<p style="margin:0 0 16px;">Enter this verification code on the MyCloudHub website to create your account. It is valid for <strong>10 minutes</strong>.</p>
<div style="text-align:center;font-size:36px;font-weight:800;letter-spacing:10px;color:#4f46e5;background:#eef2ff;border-radius:16px;padding:16px 8px;">${escapeHtml(otp)}</div>
<p style="margin:18px 0 0;font-size:13px;color:#64748b;">Do not share this code with anyone. If you did not request it, ignore this email.</p>`;
  return {
    subject,
    text,
    html: shell(subject, 'Your MyCloudHub verification code is valid for 10 minutes.', body, appUrl, 'Questions? Reply to this email.'),
  };
}
