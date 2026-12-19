import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';

const shell = (title: string, body: ReactNode) => (
  <div className="min-h-screen bg-background text-foreground px-4 py-10">
    <div className="max-w-2xl mx-auto">
      <Link to="/" className="flex items-center gap-2 font-bold text-lg"><img src="/logo-icon.png" alt="" className="w-9 h-9" /> MyCloudHub</Link>
      <h1 className="text-3xl font-bold mt-8 mb-4">{title}</h1>
      <div className="space-y-4 text-sm leading-6 text-muted-foreground">{body}</div>
      <p className="mt-10 text-xs text-muted-foreground"><Link className="underline" to="/privacy">Privacy Policy</Link> · <Link className="underline" to="/terms">Terms</Link> · <Link className="underline" to="/about">About</Link></p>
    </div>
  </div>
);

export function AboutPage() {
  return shell('About MyCloudHub', <>
    <p>MyCloudHub is a personal cloud storage dashboard that lets you connect your own Google Drive accounts and browse, search, upload, preview and organize your files from one place.</p>
    <p>Features: multi-Drive storage overview, smart categories, AI photo search and tags (optional, off by default), filters, duplicate finder, and installable PWA.</p>
    <p>Contact: hello.mycloudhub@gmail.com</p>
  </>);
}

export function PrivacyPage() {
  return shell('Privacy Policy', <>
    <p>Last updated: 19 December 2026.</p>
    <p><b>What we access.</b> When you connect a Google Drive, MyCloudHub requests access to your Drive files so it can list, preview, upload, download and organize them at your direction. We also receive your name, email address and profile picture from Google to identify the connected account.</p>
    <p><b>How we use it.</b> Drive data is used only to provide the storage features you use inside MyCloudHub. We do not sell your data, do not use it for advertising, and do not share it with third parties except the service providers needed to run the app (hosting and database).</p>
    <p><b>AI features (optional).</b> AI photo search is off by default. If you turn it on, a small thumbnail of a photo (never the original) is sent to Google Gemini to generate tags and a caption for your own search index.</p>
    <p><b>Storage & security.</b> Account passwords are hashed. Drive refresh tokens are stored server-side, encrypted when an encryption key is configured, and are never sent to your browser. You can disconnect a Drive at any time, which deletes its stored tokens.</p>
    <p><b>Your choices.</b> You can revoke MyCloudHub access anytime from your Google Account permissions page, disconnect Drives inside the app, and request account deletion by emailing hello.mycloudhub@gmail.com.</p>
    <p>MyCloudHub's use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.</p>
  </>);
}

export function TermsPage() {
  return shell('Terms of Service', <>
    <p>Last updated: 19 December 2026.</p>
    <p>MyCloudHub is provided as-is for personal cloud storage management. You are responsible for the files in your connected accounts and for keeping your login credentials safe.</p>
    <p>Do not use MyCloudHub to store or share unlawful content. We may suspend accounts that abuse the service or its connected providers.</p>
    <p>Files remain in your own Google Drive; deleting a file in MyCloudHub moves it to that Drive's trash, where Google permanently deletes it after 30 days. Keep your own backups of important files.</p>
    <p>Contact: hello.mycloudhub@gmail.com</p>
  </>);
}
