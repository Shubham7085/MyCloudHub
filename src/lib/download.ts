import { toast } from '../store/toastStore';
import { notifyDone } from './notify';

const BLOB_LIMIT = 200 * 1024 * 1024; // above this, hand off to the browser directly

// Downloads through fetch so we can report progress and a real completion
// notification. Very large files go straight to the browser (no memory copy)
// and only get a "started" notification.
export async function downloadWithNotification(url: string, name: string, sizeBytes?: number, init?: RequestInit) {
  const label = name || 'file';
  if (sizeBytes && sizeBytes > BLOB_LIMIT && !init) {
    toast(`Download started: ${label}`, 'info');
    window.open(url, '_blank');
    return;
  }
  toast(`Downloading ${label}…`, 'info');
  try {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.error || `Download failed (${res.status})`);
    }
    const total = Number(res.headers.get('content-length') || sizeBytes || 0);
    let blob: Blob;
    if (res.body && total > 0) {
      const reader = res.body.getReader();
      const chunks: BlobPart[] = [];
      let received = 0; let lastPct = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value as BlobPart); received += value.length; }
        const pct = Math.floor((received / total) * 100);
        if (pct >= lastPct + 25 && pct < 100) { lastPct = pct; toast(`Downloading ${label} — ${pct}%`, 'info'); }
      }
      blob = new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
    } else {
      blob = await res.blob();
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = label;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    notifyDone('Download complete', `Download complete: ${label}`, 'success', `dl-${label}`);
  } catch (err: any) {
    notifyDone('Download failed', `Download failed: ${label}${err?.message ? ` — ${err.message}` : ''}`, 'error', `dl-${label}`);
  }
}
