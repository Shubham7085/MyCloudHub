// Auto photo backup (PWA-feasible version).
//
// Honest limits: a web app cannot read the phone gallery in the background.
// Backup runs while MyCloudHub is open: the user picks a folder once
// (File System Access API where available — Chrome desktop; the handle is
// kept in IndexedDB), and the app re-scans it every 15 minutes and whenever
// it comes back to the foreground, uploading only new photos/videos.
// Where folder handles are unavailable (most Android browsers), the user
// picks the folder/photos manually and each pick is scanned the same way —
// already-backed-up files are skipped by name+size+modified time.
import { useUploadStore } from '../store/uploadStore';
import { toast } from '../store/toastStore';

export interface BackupSettings {
  enabled: boolean;
  driveId: string;
  folderId: string;      // Drive folder "MyCloudHub Backup"
  folderName: string;    // picked local folder name
  lastRun: number;
  backedCount: number;
}
const LS_KEY = 'mch-auto-backup';
export const getBackupSettings = (): BackupSettings => {
  try { return { enabled: false, driveId: '', folderId: '', folderName: '', lastRun: 0, backedCount: 0, ...JSON.parse(localStorage.getItem(LS_KEY) || '{}') }; }
  catch { return { enabled: false, driveId: '', folderId: '', folderName: '', lastRun: 0, backedCount: 0 }; }
};
export const saveBackupSettings = (patch: Partial<BackupSettings>) => {
  const next = { ...getBackupSettings(), ...patch };
  try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch {}
  window.dispatchEvent(new CustomEvent('mch-backup-settings'));
  return next;
};

// --- tiny IndexedDB wrapper (folder handle + backed-up file keys) ---
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('mch-auto-backup', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((resolve) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => resolve(undefined);
  });
}
async function kvSet(key: string, value: any) {
  const db = await idb();
  return new Promise<void>((resolve) => {
    const r = db.transaction('kv', 'readwrite').objectStore('kv').put(value, key);
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
  });
}

export const supportsFolderHandle = () => typeof (window as any).showDirectoryPicker === 'function';

export async function pickBackupFolder(): Promise<string | null> {
  const handle = await (window as any).showDirectoryPicker({ mode: 'read' });
  await kvSet('folderHandle', handle);
  return handle.name as string;
}

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
const isMedia = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/')
  || /\.(jpe?g|png|gif|webp|heic|heif|mp4|mov|mkv|webm)$/i.test(f.name);

async function collectFromHandle(dir: any, out: File[], depth = 0): Promise<void> {
  if (depth > 4 || out.length >= 2000) return;
  for await (const entry of dir.values()) {
    if (out.length >= 2000) return;
    if (entry.kind === 'file') {
      try { const f = await entry.getFile(); if (isMedia(f)) out.push(f); } catch {}
    } else if (entry.kind === 'directory') {
      await collectFromHandle(entry, out, depth + 1);
    }
  }
}

export async function ensureBackupDriveFolder(driveId: string): Promise<string> {
  const settings = getBackupSettings();
  if (settings.driveId === driveId && settings.folderId) return settings.folderId;
  const list = await fetch(`/api/drives/${driveId}/files?folderId=root&sortBy=name&sortDir=asc`, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  const existing = (list.files || []).find((f: any) => f.mimeType === 'application/vnd.google-apps.folder' && f.name === 'MyCloudHub Backup');
  let folderId = existing?.id as string | undefined;
  if (!folderId) {
    const r = await fetch(`/api/drives/${driveId}/folders`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ name: 'MyCloudHub Backup', parentId: 'root' }),
    });
    const d = await r.json().catch(() => ({}));
    folderId = d.folder?.id;
    if (!folderId) throw new Error(d.error || 'Could not create the backup folder in Drive.');
  }
  saveBackupSettings({ driveId, folderId });
  return folderId;
}

let scanning = false;
// Scans the given files (or the saved folder handle) and queues new media
// for upload. Returns how many new files were queued.
export async function runBackupScan(picked?: File[], opts?: { quiet?: boolean }): Promise<number> {
  const settings = getBackupSettings();
  if (!settings.enabled || !settings.driveId || scanning) return 0;
  scanning = true;
  try {
    let files: File[] = [];
    if (picked?.length) {
      files = picked.filter(isMedia);
    } else {
      const handle: any = await kvGet('folderHandle');
      if (!handle) return 0;
      let perm = await handle.queryPermission?.({ mode: 'read' });
      if (perm !== 'granted' && !opts?.quiet) perm = await handle.requestPermission?.({ mode: 'read' });
      if (perm !== 'granted') return 0;
      await collectFromHandle(handle, files);
    }
    const backed: string[] = (await kvGet<string[]>('backedKeys')) || [];
    const backedSet = new Set(backed);
    const fresh = files.filter(f => !backedSet.has(fileKey(f)));
    saveBackupSettings({ lastRun: Date.now() });
    if (!fresh.length) {
      if (!opts?.quiet) toast('Backup is up to date — no new photos found.', 'success');
      return 0;
    }
    const folderId = await ensureBackupDriveFolder(settings.driveId);
    const { added } = useUploadStore.getState().addTasks(fresh.slice(0, 1000), settings.driveId, folderId);
    if (added > 0) {
      toast(`Backing up ${added} new photo${added === 1 ? '' : 's'}/video${added === 1 ? '' : 's'}…`, 'info');
      // Mark a file as backed up only once its upload actually completes.
      const pending = new Map(fresh.slice(0, 1000).map(f => [`${f.name}|${f.size}`, fileKey(f)]));
      const unsub = useUploadStore.subscribe((state) => {
        let changed = false;
        for (const t of state.tasks) {
          const k = pending.get(`${t.file.name}|${t.file.size}`);
          if (k && t.status === 'completed') { backedSet.add(k); pending.delete(`${t.file.name}|${t.file.size}`); changed = true; }
          if (k && (t.status === 'error' || t.status === 'canceled')) pending.delete(`${t.file.name}|${t.file.size}`);
        }
        if (changed) {
          const all = [...backedSet].slice(-20000);
          void kvSet('backedKeys', all);
          saveBackupSettings({ backedCount: all.length });
        }
        if (!pending.size) unsub();
      });
      setTimeout(() => unsub(), 6 * 3600000);
    }
    return added;
  } catch (e: any) {
    if (!opts?.quiet) toast(e?.message || 'Backup scan failed.', 'error');
    return 0;
  } finally { scanning = false; }
}

// Periodic runner: scan on start, every 15 minutes, and when the app
// returns to the foreground — only while MyCloudHub is open.
export function startAutoBackupRunner() {
  const tick = () => { if (getBackupSettings().enabled) void runBackupScan(undefined, { quiet: true }); };
  const first = setTimeout(tick, 8000);
  const interval = setInterval(tick, 15 * 60000);
  const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => { clearTimeout(first); clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
}
