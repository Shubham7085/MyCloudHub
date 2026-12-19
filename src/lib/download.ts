import { toast } from '../store/toastStore';
import { notifyDone, notifyProgress, notifySystem, clearProgress, fmtBytes, fmtEta } from './notify';

const BLOB_LIMIT = 200 * 1024 * 1024; // above this, hand off to the browser directly

// Downloads through fetch so we can report progress and a real completion
// notification. Very large files go straight to the browser (no memory copy)
// and only get a "started" notification.
export async function downloadWithNotification(url: string, name: string, sizeBytes?: number, init?: RequestInit) {
  const label = name || 'file';
  if (sizeBytes && sizeBytes > BLOB_LIMIT && !init) {
    toast(`Download started: ${label}`, 'info');
    void notifySystem(`Downloading ${label}`, `Download started: ${label} (${fmtBytes(sizeBytes)}) — progress is shown by the browser for large files.`, `dl-${label}`);
    window.open(url, '_blank');
    return;
  }
  toast(`Downloading ${label}…`, 'info');
  notifyProgress(`dl-${label}`, `Downloading ${label}`, sizeBytes ? `0% · 0 B of ${fmtBytes(sizeBytes)}` : 'Starting…', 0, true);
  const startedAt = Date.now();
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
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value as BlobPart); received += value.length; }
        const pct = Math.min(99, Math.floor((received / total) * 100));
        const elapsed = (Date.now() - startedAt) / 1000;
        const speed = elapsed > 0.5 ? received / elapsed : 0;
        const eta = speed > 0 ? (total - received) / speed : undefined;
        notifyProgress(`dl-${label}`, `Downloading ${label}`,
          `${pct}% · ${fmtBytes(received)} of ${fmtBytes(total)}${speed > 0 ? ` · ${fmtBytes(speed)}/s` : ''}${fmtEta(eta)}`, pct);
      }
      blob = new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
    } else if (res.body) {
      const reader = res.body.getReader(); const chunks: BlobPart[] = []; let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value as BlobPart); received += value.length; }
        const elapsed = (Date.now() - startedAt) / 1000;
        const speed = elapsed > 0.5 ? received / elapsed : 0;
        notifyProgress(`dl-${label}`, `Downloading ${label}`,
          `${fmtBytes(received)} downloaded${speed > 0 ? ` · ${fmtBytes(speed)}/s` : ''}`, 0);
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
    clearProgress(`dl-${label}`);
    notifyDone('Download complete', `Download complete: ${label}`, 'success', `dl-${label}`);
  } catch (err: any) {
    clearProgress(`dl-${label}`);
    notifyDone('Download failed', `Download failed: ${label}${err?.message ? ` — ${err.message}` : ''}`, 'error', `dl-${label}`);
  }
}
