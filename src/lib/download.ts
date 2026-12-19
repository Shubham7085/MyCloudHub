import { notifyDone, notifyProgress, notifySystem, clearProgress, fmtBytes, fmtEta } from './notify';

const BLOB_LIMIT = 200 * 1024 * 1024; // above this, hand off to the browser directly

// Batch tracking: no per-file toasts. Progress goes to the ongoing
// notification; one summary toast fires when the last download finishes.
let dlActive = 0, dlDone = 0, dlFailed = 0, dlLastName = '';
function dlFinish(ok: boolean, label: string) {
  dlActive--; if (ok) dlDone++; else dlFailed++; dlLastName = label;
  if (dlActive > 0) return;
  const body = dlDone === 1 && dlFailed === 0 ? `Download complete: ${dlLastName}`
    : dlDone === 0 ? `Download failed: ${dlFailed} file${dlFailed === 1 ? '' : 's'} could not be downloaded.`
    : `Downloads finished: ${dlDone} downloaded${dlFailed ? `, ${dlFailed} failed` : ''}.`;
  notifyDone(dlFailed ? 'Downloads finished' : 'Download complete', body, dlFailed ? 'error' : 'success', 'downloads');
  dlDone = 0; dlFailed = 0;
}

// Downloads through fetch so we can report progress and a real completion
// notification. Very large files go straight to the browser (no memory copy)
// and only get a "started" notification.
export async function downloadWithNotification(url: string, name: string, sizeBytes?: number, init?: RequestInit) {
  const label = name || 'file';
  if (sizeBytes && sizeBytes > BLOB_LIMIT && !init) {
    void notifySystem(`Downloading ${label}`, `Download started: ${label} (${fmtBytes(sizeBytes)}) — progress is shown by the browser for large files.`, `dl-${label}`);
    window.open(url, '_blank');
    return;
  }
  // Large POST download (e.g. password-protected share link): a fetch would
  // buffer the whole file in memory as a Blob. Submit a form instead so the
  // browser streams it straight to disk (server parses urlencoded bodies).
  if (sizeBytes && sizeBytes > BLOB_LIMIT && init && (init.method || 'GET').toUpperCase() === 'POST' && typeof init.body === 'string') {
    try {
      const fields = JSON.parse(init.body);
      if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
        const form = document.createElement('form');
        form.method = 'POST'; form.action = url; form.target = '_blank'; form.style.display = 'none';
        for (const [k, v] of Object.entries(fields)) {
          if (v === undefined || v === null) continue;
          const input = document.createElement('input');
          input.type = 'hidden'; input.name = k; input.value = String(v);
          form.appendChild(input);
        }
        document.body.appendChild(form); form.submit(); form.remove();
        void notifySystem(`Downloading ${label}`, `Download started: ${label} (${fmtBytes(sizeBytes)}) — progress is shown by the browser for large files.`, `dl-${label}`);
        return;
      }
    } catch { /* not JSON: fall through to fetch/blob path */ }
  }
  dlActive++;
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
    dlFinish(true, label);
  } catch (err: any) {
    clearProgress(`dl-${label}`);
    dlFinish(false, label);
  }
}
