# MyCloudHub email deliverability (OTP / password reset)

Code can align the sender, headers, plain-text part and links — and now does.
It cannot create domain authentication for a domain you do not own. That is
the part that decides most Spam-folder placement.

## Current setup: Gmail SMTP (`hello.mycloudhub@gmail.com`)

- Keep `SMTP_USER` as the sending Gmail address. The app now forces the
  visible From, envelope sender and Reply-To to that same account, with the
  display name **MyCloudHub**. Do not set `EMAIL_FROM` to another address or
  domain while using Gmail SMTP — a mismatched From breaks alignment.
- Google already publishes SPF, DKIM and DMARC for `gmail.com` and signs the
  mail itself. You **cannot** add your own SPF/DKIM/DMARC records for
  `gmail.com` (or for `vercel.app`), and no code change can do that.
- A brand-new Gmail sender has little reputation, so early OTP/reset mail may
  still land in Spam. Ask recipients to mark it **Not spam** and add the
  sender to contacts; send only mail users requested; keep volume steady.
- Check a received message: Gmail → ⋮ → **Show original**. You want
  `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`, all for `gmail.com`.

## Durable fix: your own domain + Resend

1. Buy/own a domain (for example `mycloudhub.in`) and add it to Vercel so the
   app and its email links live on the same domain.
2. In Resend → Domains, add the domain (a sending subdomain such as
   `send.mycloudhub.in` is fine and keeps the root domain's reputation
   separate). Resend shows the exact DNS records to publish.
3. Publish **exactly** the records Resend gives you at your DNS provider:
   - **DKIM**: the CNAME/TXT record(s) Resend lists (selector-based). This is
     what cryptographically signs each message with your domain.
   - **SPF**: one TXT record on the sending host, e.g.
     `v=spf1 include:_spf.resend.com ~all` — use Resend's exact value.
     Never publish two SPF records for the same host; merge all `include:`
     mechanisms into a single record.
   - The MX/return-path record Resend lists, if any, so bounces align too.
4. Wait for Resend to show the domain **Verified**, then set in Vercel:

   ```env
   RESEND_API_KEY=<your key>
   EMAIL_FROM=MyCloudHub <no-reply@send.mycloudhub.in>
   EMAIL_REPLY_TO=support@mycloudhub.in
   APP_URL=https://mycloudhub.in
   ```

   `EMAIL_REPLY_TO` must be on the same domain as `EMAIL_FROM` (the app
   ignores cross-domain values). Remove the Gmail `SMTP_*` values or leave
   them — Resend takes priority when its key is set. Redeploy.
5. Add **DMARC** at host `_dmarc` (TXT), starting in monitoring mode:

   ```text
   v=DMARC1; p=none; rua=mailto:dmarc@mycloudhub.in; adkim=s; aspf=s; pct=100
   ```

   After a week or two of reports showing your real mail passing aligned
   SPF/DKIM, tighten step by step: `p=quarantine; pct=25` → `pct=100` →
   `p=reject`. Do not jump straight to `reject` before checking reports.
6. Test: trigger an OTP and a password reset to a Gmail and an Outlook
   address. In **Show original** / message headers confirm
   `spf=pass`, `dkim=pass`, `dmarc=pass` with your domain, and that the mail
   lands in Inbox. Only then is Spam placement actually fixed.

## What the code already does

- From name always `MyCloudHub`; From/envelope/Reply-To aligned (Gmail mode
  forces the authenticated account; Resend mode uses the verified domain).
- Matching plain-text part containing the full OTP / full reset link; the
  HTML reset mail also shows the full fallback link visibly.
- All links point to `APP_URL` only; no link shorteners or tracking domains.
- `Message-ID` on the sender domain, `Auto-Submitted: auto-generated` and
  `X-Auto-Response-Suppress` headers; no fake `List-Unsubscribe` (these are
  transactional messages the user requested).
- Optional DKIM signing for a custom-domain SMTP account via
  `DKIM_DOMAIN_NAME`, `DKIM_SELECTOR`, `DKIM_PRIVATE_KEY` (only used when the
  From domain matches). Not needed for Gmail or Resend.
