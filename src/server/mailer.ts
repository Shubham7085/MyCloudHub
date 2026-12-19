/**
 * MyCloudHub transactional email — FREE providers only.
 * Priority: Resend free tier (RESEND_API_KEY) → Gmail SMTP (SMTP_USER/SMTP_PASS App Password).
 * No paid service is ever used. If neither is configured, sending is skipped
 * (caller must not reveal this to the requester).
 */
import nodemailer from 'nodemailer';

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS));
}

function fromAddress(): string {
  if (process.env.EMAIL_FROM) return process.env.EMAIL_FROM;
  if (process.env.SMTP_USER) return `MyCloudHub <${process.env.SMTP_USER}>`;
  // Resend free tier default sender (works without domain verification,
  // but only delivers to the Resend account owner's email until a domain is verified).
  return 'MyCloudHub <onboarding@resend.dev>';
}

export async function sendEmail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  // 1) Resend free tier via fetch
  if (process.env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: fromAddress(), to: [to], reply_to: process.env.SMTP_USER || undefined, subject, html, text }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Resend email failed (${res.status}): ${body.slice(0, 200)}`);
    }
    return true;
  }

  // 2) Gmail SMTP with App Password (free)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({ from: fromAddress(), replyTo: process.env.SMTP_USER || undefined, to, subject, html, text, headers: { 'X-Entity-Ref-ID': `mycloudhub-${Date.now()}` } });
    return true;
  }

  return false; // not configured
}

export function passwordResetEmail(name: string, resetUrl: string, appUrl: string) {
  const safeName = (name || 'there').replace(/[<>&"]/g, '');
  const subject = 'Your MyCloudHub password reset link';
  const text = [
    `Hi ${safeName},`,
    '',
    'We received a request to reset your MyCloudHub password.',
    `Reset link (valid for 1 hour, one-time use): ${resetUrl}`,
    '',
    'Agar ye request aapne nahi ki, to is email ko ignore karein — aapka password nahi badlega.',
    '',
    '— MyCloudHub · Store · Sync · Access Anywhere',
  ].join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#eef1ff;font-family:Inter,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:linear-gradient(135deg,#dbe4ff,#f3e8ff);padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:rgba(255,255,255,.92);border-radius:24px;overflow:hidden;box-shadow:0 20px 50px rgba(79,70,229,.18);">
<tr><td style="padding:28px 32px 8px;text-align:center;">
<img src="${appUrl}/logo-icon.png" alt="MyCloudHub" width="72" style="display:block;margin:0 auto 10px;">
<div style="font-size:26px;font-weight:800;color:#0f1e4d;">MyCloud<span style="background:linear-gradient(90deg,#2563eb,#9333ea);-webkit-background-clip:text;background-clip:text;color:#6d28d9;">Hub</span></div>
<div style="font-size:12px;letter-spacing:2px;color:#64748b;margin-top:4px;">STORE · SYNC · ACCESS ANYWHERE</div>
</td></tr>
<tr><td style="padding:20px 32px 8px;color:#1e293b;font-size:15px;line-height:1.65;">
<p style="margin:0 0 12px;">Hi <strong>${safeName}</strong>,</p>
<p style="margin:0 0 12px;">We received a request to reset your MyCloudHub password. Tap the button below to set a new one.</p>
<p style="margin:0 0 20px;color:#475569;">Password reset karne ke liye neeche wale button par tap karein. Ye link <strong>1 ghante</strong> ke liye valid hai aur sirf <strong>ek baar</strong> use hoga.</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td style="border-radius:999px;background:linear-gradient(90deg,#2563eb,#9333ea);">
<a href="${resetUrl}" style="display:inline-block;padding:14px 34px;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;border-radius:999px;">Reset Password</a>
</td></tr></table>
<p style="margin:22px 0 18px;font-size:13px;color:#64748b;">Button kaam na kare to email ke plain-text hisse me diya link copy karke browser me kholein.</p>
<p style="margin:0;font-size:13px;color:#64748b;">Agar ye request aapne nahi ki, to is email ko ignore karein — aapka password nahi badlega.</p>
</td></tr>
<tr><td style="padding:18px 32px 26px;text-align:center;font-size:12px;color:#94a3b8;">MyCloudHub · Your files are safe and synced.</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject, html, text };
}

export function otpEmail(name: string, otp: string) {
  const safeName = (name || 'there').replace(/[<>&"]/g, '');
  const subject = 'Your MyCloudHub verification code';
  const text = [
    `Hi ${safeName},`, '',
    `Your MyCloudHub verification code is: ${otp}`, '',
    'Ye code 10 minute ke liye valid hai. Account banane ke liye website par ye code dalen.',
    'Agar ye request aapne nahi ki, to is email ko ignore karein.', '',
    '— MyCloudHub',
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#eef1ff;font-family:Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:24px;padding:32px;">
<tr><td style="text-align:center;color:#0f1e4d;font-size:24px;font-weight:800;">MyCloudHub</td></tr>
<tr><td style="padding-top:18px;color:#1e293b;font-size:15px;line-height:1.65;">
<p style="margin:0 0 12px;">Hi <strong>${safeName}</strong>,</p>
<p style="margin:0 0 16px;">Account banane ke liye apna verification code neeche hai. Ye code <strong>10 minute</strong> ke liye valid hai.</p>
<div style="text-align:center;font-size:36px;font-weight:800;letter-spacing:10px;color:#4f46e5;background:#eef2ff;border-radius:16px;padding:16px 8px;">${otp}</div>
<p style="margin:18px 0 0;font-size:13px;color:#64748b;">Agar ye request aapne nahi ki, to is email ko ignore karein. Code kisi ke saath share na karein.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}
