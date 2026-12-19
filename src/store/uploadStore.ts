import { create } from 'zustand';
import { toast } from './toastStore';
import { maybeAnalyzeUploaded } from '../lib/aiClient';
import { notifyDone, notifyProgress, notifySystem, clearProgress, fmtBytes, fmtEta } from '../lib/notify';
import { useDriveStore } from './driveStore';
import { pickUploadDrive, isOverCap } from '../lib/driveCap';
import { backgroundUploadStart, backgroundUploadUpdate, backgroundUploadStop } from '../lib/backgroundUpload';
import { RollingSpeedTracker, adaptiveChunkSize, uploadSlotCost, UPLOAD_SLOT_BUDGET, MIN_CHUNK } from '../lib/uploadSpeed';

export const MAX_UPLOAD_FILES = 1000;
export const UPLOAD_CONCURRENCY = 8; // max files at once (weighted slots, see uploadSpeed.ts)

export interface UploadTask {
  id: string;
  file: File;
  driveId: string;
  folderId: string;
  progress: number;
  status: 'pending' | 'uploading' | 'paused' | 'completed' | 'error' | 'canceled';
  uploadedBytes: number;
  totalBytes: number;
  error?: string;
  xhr?: XMLHttpRequest; // To abort the upload
  speed?: number; // bytes per second
  eta?: number; // seconds remaining
  startTime?: number; // timestamp in ms
  uploadUrl?: string; // Google Drive resumable upload session URL
  lastProgressAt?: number;
  pausedByUser?: boolean;
}

interface UploadState {
  tasks: UploadTask[];
  // Single aggregate speed/ETA for the current batch, measured from
  // server-confirmed bytes. The upload widget and the system
  // notification both read these exact values so they always agree.
  batchSpeed?: number;
  batchEta?: number;
  addTask: (file: File, driveId: string, folderId: string) => void;
  addTasks: (files: File[], driveId: string, folderId: string) => { added: number; skipped: number };
  pumpQueue: () => void;
  removeTask: (id: string) => void;
  pauseTask: (id: string) => void;
  resumeTask: (id: string) => void;
  cancelTask: (id: string) => void;
  clearCompleted: () => void;
  resetUploads: () => void;
  updateTaskProgress: (id: string, uploadedBytes: number, confirmed?: boolean) => void;
  setTaskStatus: (id: string, status: UploadTask['status'], error?: string) => void;
}

export interface SavedSession { name: string; size: number; type: string; driveId: string; folderId: string; uploadUrl: string; savedAt: number; }
const LS_KEY = 'mch-upload-sessions';
export const getSavedSessions = (): SavedSession[] => { try { return (JSON.parse(localStorage.getItem(LS_KEY) || '[]') as SavedSession[]).filter(x => Date.now() - x.savedAt < 7 * 86400000); } catch { return []; } };
const saveSession = (x: SavedSession) => { try { localStorage.setItem(LS_KEY, JSON.stringify([...getSavedSessions().filter(y => !(y.name === x.name && y.size === x.size)), x].slice(-50))); } catch {} };
const dropSession = (name: string, size: number) => { try { localStorage.setItem(LS_KEY, JSON.stringify(getSavedSessions().filter(y => !(y.name === name && y.size === size)))); } catch {} };
export const dropSavedSession = dropSession;
export const clearSavedSessions = () => { try { localStorage.removeItem(LS_KEY); } catch {} };


// Generation guard: every resume/pause/cancel/remove/reset bumps the
// task's generation. An older async upload loop that wakes up after an
// await (session fetch, offset query, chunk, retry sleep) sees a stale
// generation and stops instead of double-uploading or flipping status.
const generations = new Map<string, number>();
// Speed is measured ONLY from server-confirmed bytes (chunk 308/200 or
// file completion), never from XHR progress bytes: the browser buffers
// progress bytes ahead of the real uplink, which made the displayed
// speed roughly double the phone's actual network speed.
const taskTrackers = new Map<string, RollingSpeedTracker>();
const confirmedByTask = new Map<string, number>();
const batchTracker = new RollingSpeedTracker();
const trackerFor = (id: string) => {
  let t = taskTrackers.get(id);
  if (!t) { t = new RollingSpeedTracker(); taskTrackers.set(id, t); }
  return t;
};
// Record newly confirmed bytes for a task; returns its rolling speed.
// The first observation per task is a baseline (resumed offset was not
// uploaded now) and contributes nothing to the aggregate speed.
function noteConfirmed(id: string, confirmedBytes: number, now: number): number | undefined {
  const prev = confirmedByTask.get(id);
  const speed = trackerFor(id).observeConfirmed(confirmedBytes, now);
  if (prev === undefined) {
    confirmedByTask.set(id, confirmedBytes);
  } else if (confirmedBytes > prev) {
    confirmedByTask.set(id, confirmedBytes);
    batchTracker.addConfirmed(confirmedBytes - prev, now);
  }
  return speed;
}
const bumpGen = (id: string) => { const g = (generations.get(id) || 0) + 1; generations.set(id, g); return g; };
const isStale = (id: string, gen: number) => generations.get(id) !== gen;

// Current upload batch for the ongoing progress notification.
let batchIds = new Set<string>();
function reportUploadProgress(tasks: UploadTask[], force = false) {
  const batch = tasks.filter(t => batchIds.has(t.id) && t.status !== 'canceled');
  if (!batch.length) return;
  const active = batch.filter(t => t.status === 'pending' || t.status === 'uploading' || t.status === 'paused');
  if (!active.length) return;
  const total = batch.reduce((a, t) => a + t.totalBytes, 0);
  const uploaded = batch.reduce((a, t) => a + (t.status === 'completed' ? t.totalBytes : Math.min(t.uploadedBytes, t.totalBytes)), 0);
  const pct = total > 0 ? Math.min(99, Math.floor((uploaded / total) * 100)) : 0;
  const done = batch.filter(t => t.status === 'completed').length;
  const failed = batch.filter(t => t.status === 'error').length;
  const paused = !batch.some(t => t.status === 'uploading') && batch.some(t => t.status === 'paused');
  // Aggregate speed from confirmed bytes only (see uploadSpeed.ts).
  // ETA uses confirmed remaining bytes: buffered-but-unconfirmed bytes
  // still have to cross the network, so they count as remaining.
  const confirmedTotal = batch.reduce((a, t) => a + (t.status === 'completed' ? t.totalBytes : Math.min(confirmedByTask.get(t.id) ?? 0, t.totalBytes)), 0);
  const speed = !paused && batch.some(t => t.status === 'uploading') ? batchTracker.speedAt(Date.now()) : undefined;
  const eta = speed && speed > 0 ? Math.max(0, total - confirmedTotal) / speed : undefined;
  const cur = useUploadStore.getState();
  if (cur.batchSpeed !== speed || cur.batchEta !== eta) useUploadStore.setState({ batchSpeed: speed, batchEta: eta });
  const title = paused ? 'Upload paused' : batch.length === 1 ? `Uploading ${batch[0].file.name}` : 'Uploading files';
  const body = `${pct}% · ${fmtBytes(uploaded)} of ${fmtBytes(total)} · ${done} of ${batch.length} file${batch.length === 1 ? '' : 's'} done${failed ? ` · ${failed} failed` : ''}${speed && speed > 0 && !paused ? ` · ${fmtBytes(speed)}/s` : ''}${paused ? '' : fmtEta(eta)}`;
  notifyProgress('uploads', title, body, pct, force);
  backgroundUploadUpdate(title, body, pct, force);
}

export const useUploadStore = create<UploadState>((set, get) => ({
  tasks: [],
  batchSpeed: undefined,
  batchEta: undefined,

  addTask: (file, driveId, folderId) => { get().addTasks([file], driveId, folderId); },

  addTasks: (files, driveId, folderId) => {
    const accepted = files.slice(0, MAX_UPLOAD_FILES);
    const skipped = files.length - accepted.length;
    if (skipped > 0) toast(`A maximum of ${MAX_UPLOAD_FILES} files can be uploaded at once. ${skipped} file${skipped === 1 ? '' : 's'} were skipped — select them again later.`, 'error');
    if (!accepted.length) return { added: 0, skipped };
    const saved = getSavedSessions();
    // 90% fill cap: route each file to a drive that stays under 90% used
    // (counting already-queued uploads). Explicit folder uploads stay put
    // unless that drive is at/over the cap, then they go to root elsewhere.
    const drives = useDriveStore.getState().drives;
    const reserved = new Map<string, number>();
    for (const t of get().tasks)
      if (t.status === 'pending' || t.status === 'uploading' || t.status === 'paused')
        reserved.set(t.driveId, (reserved.get(t.driveId) || 0) + t.totalBytes - t.uploadedBytes);
    const newTasks: UploadTask[] = [];
    let capSkipped = 0; const warned = new Set<string>();
    for (const file of accepted) {
      const target = drives.length ? pickUploadDrive(drives, file.size, reserved, driveId) : null;
      if (drives.length && !target) { capSkipped++; continue; }
      const destId = target ? target.id : driveId;
      const destFolder = destId === driveId ? folderId : 'root';
      reserved.set(destId, (reserved.get(destId) || 0) + file.size);
      if (target && isOverCap(target, (reserved.get(destId) || 0) - file.size) === false &&
          (target.used_space + (reserved.get(destId) || 0)) / target.total_space >= 0.85 && !warned.has(destId)) {
        warned.add(destId);
        const label = target.email || target.name || 'A drive';
        toast(`${label} is almost 90% full — new uploads will go to another drive.`, 'info');
        void notifySystem('Drive almost full', `${label} is nearing the 90% limit. New uploads will use another drive.`, `drive-cap-${destId}`);
      }
      newTasks.push({
        id: crypto.randomUUID(), file, driveId: destId, folderId: destFolder,
        progress: 0, status: 'pending', uploadedBytes: 0, totalBytes: file.size,
        uploadUrl: destId === driveId ? saved.find(x => x.name === file.name && x.size === file.size)?.uploadUrl : undefined,
      });
    }
    if (capSkipped > 0) {
      const msg = `All drives are at or over 90% full, so ${capSkipped} file${capSkipped === 1 ? '' : 's'} could not be uploaded. Connect another drive or free up space.`;
      toast(msg, 'error');
      void notifySystem('No drive under 90%', msg, 'drive-cap-none');
    }
    if (!newTasks.length) return { added: 0, skipped: skipped + capSkipped };
    if (newTasks.some(t => t.uploadUrl)) toast('The earlier upload will resume from where it stopped.', 'info');
    if (!get().tasks.some(t => t.status === 'pending' || t.status === 'uploading' || t.status === 'paused')) { batchIds = new Set(); batchTracker.reset(); }
    newTasks.forEach(t => batchIds.add(t.id));
    set(state => ({ tasks: [...state.tasks, ...newTasks] }));
    get().pumpQueue();
    backgroundUploadStart('Uploading files', `${newTasks.length} file${newTasks.length === 1 ? '' : 's'} queued`, 0);
    reportUploadProgress(get().tasks, true);
    return { added: newTasks.length, skipped: skipped + capSkipped };
  },

  pumpQueue: () => {
    // Weighted parallelism (see uploadSpeed.ts): up to 8 small files,
    // 4 medium, or 2 large at once. Small-file batches (e.g. 1000
    // photos) were latency-bound at 4 parallel; large files stay capped
    // so they do not split the uplink into crawls.
    let used = get().tasks.filter(t => t.status === 'uploading')
      .reduce((a, t) => a + uploadSlotCost(t.totalBytes), 0);
    for (const t of get().tasks.filter(t => t.status === 'pending')) {
      const cost = uploadSlotCost(t.totalBytes);
      if (used + cost > UPLOAD_SLOT_BUDGET) continue;
      used += cost;
      void get().resumeTask(t.id);
    }
  },
  removeTask: (id) => {
    bumpGen(id);
    taskTrackers.delete(id); confirmedByTask.delete(id);
    const task = get().tasks.find(t => t.id === id);
    try { task?.xhr?.abort(); } catch { /* ignore */ }
    set(state => ({ tasks: state.tasks.filter(t => t.id !== id) }));
  },

  resetUploads: () => {
    for (const t of get().tasks) { bumpGen(t.id); try { t.xhr?.abort(); } catch { /* ignore */ } }
    batchIds = new Set();
    taskTrackers.clear(); confirmedByTask.clear(); batchTracker.reset();
    try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
    clearProgress('uploads');
    backgroundUploadStop();
    set({ tasks: [], batchSpeed: undefined, batchEta: undefined });
  },

  pauseTask: (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task && task.status === 'uploading') {
      bumpGen(id);
      // Paused time must not drag the measured speed down.
      taskTrackers.get(id)?.resetClock(); batchTracker.resetClock();
      if (task.xhr) {
        task.xhr.abort(); // Abort current chunk/upload
      }
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'paused', pausedByUser: true } : t)
      }));
      get().pumpQueue();
      reportUploadProgress(get().tasks, true);
    }
  },

  resumeTask: async (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task && (task.status === 'paused' || task.status === 'pending' || task.status === 'error')) {
      const gen = bumpGen(id);
      const usedSlots = get().tasks.filter(t => t.status === 'uploading')
        .reduce((a, t) => a + uploadSlotCost(t.totalBytes), 0);
      if (usedSlots > 0 && usedSlots + uploadSlotCost(task.totalBytes) > UPLOAD_SLOT_BUDGET) {
        set(state => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'pending' } : t) }));
        return;
      }
      // Fresh upload (no resumable session): confirmed baseline is 0, so
      // even a small file completing in one chunk counts toward speed.
      // Resumed uploads get their baseline from the offset query instead.
      if (!task.uploadUrl && !confirmedByTask.has(id)) noteConfirmed(id, 0, Date.now());
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'uploading', pausedByUser: false, speed: undefined, eta: undefined, lastProgressAt: Date.now() } : t)
      }));
      
      let uploadUrl = task.uploadUrl;

      if (!uploadUrl) {
        try {
          const res = await fetch(`/api/drives/${task.driveId}/upload/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              name: task.file.name,
              mimeType: task.file.type || 'application/octet-stream',
              parentId: task.folderId,
              size: task.file.size
            })
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.code === 'REAUTH_REQUIRED' ? 'Drive expired - reconnect it from Connected Drives' : (errData.error || 'Failed to create upload session'));
          }
          const data = await res.json();
          if (isStale(id, gen)) return;
          uploadUrl = data.uploadUrl;

          // Save uploadUrl in case we need to resume later
          set(state => ({
            tasks: state.tasks.map(t => t.id === id ? { ...t, uploadUrl } : t)
          }));
          saveSession({ name: task.file.name, size: task.file.size, type: task.file.type, driveId: task.driveId, folderId: task.folderId, uploadUrl, savedAt: Date.now() });
        } catch (err: any) {
          if (!isStale(id, gen)) get().setTaskStatus(id, 'error', err?.message || 'Session error');
          return;
        }
      }

      if (!uploadUrl) {
        get().setTaskStatus(id, 'error', 'No upload URL');
        return;
      }

      if (uploadUrl === 'mock-upload-url') {
        // Fallback for mock demo user
        setTimeout(() => { if (!isStale(id, gen)) get().setTaskStatus(id, 'completed'); }, 1000);
        return;
      }

      // Chunked resumable upload with ADAPTIVE chunk size targeting
      // ~4s of data per chunk at the confirmed rate (4–32 MB, multiples
      // of 256 KB as Drive requires): small enough not to buffer far
      // ahead of the uplink or cost much to re-send, large enough that
      // round-trip gaps between chunks do not sag sustained speed.
      // If the tab/app is frozen or the network drops, we ask Google
      // for the current offset and continue from there.
      let chunkSize = 16 * 1024 * 1024;
      const queryOffset = async (): Promise<number | 'done'> => {
        try {
          const q = await fetch(uploadUrl!, { method: 'PUT', headers: { 'Content-Range': `bytes */${task.file.size}` } });
          if (q.status >= 200 && q.status < 300) return 'done';
          const range = q.headers.get('Range');
          if (q.status === 308 && range) return parseInt(range.split('-')[1], 10) + 1;
        } catch { /* offline / frozen: caller retries */ }
        return 0;
      };
      let offset = 0;
      if (task.uploadedBytes > 0 || getSavedSessions().some(x => x.uploadUrl === uploadUrl)) {
        const q = await queryOffset();
        if (isStale(id, gen)) return;
        if (q === 'done') { get().setTaskStatus(id, 'completed'); dropSession(task.file.name, task.file.size); return; }
        offset = q;
        if (offset > 0) get().updateTaskProgress(id, offset, true);
      }
      let failures = 0;
      while (offset < task.file.size) {
        if (isStale(id, gen)) return;
        const current = get().tasks.find(t => t.id === id);
        if (!current || current.pausedByUser || current.status === 'paused' || current.status === 'canceled') return;
        const endByte = Math.min(offset + chunkSize, task.file.size);
        const chunkStartedAt = Date.now();
        let lastUiAt = 0;
        const result = await new Promise<{ ok: boolean; status: number; body: string }>((resolve) => {
          const xhr = new XMLHttpRequest();
          set(state => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, xhr, startTime: t.startTime || Date.now(), lastProgressAt: Date.now() } : t) }));
          xhr.open('PUT', uploadUrl!, true);
          xhr.setRequestHeader('Content-Range', `bytes ${offset}-${endByte - 1}/${task.file.size}`);
          xhr.upload.onprogress = (event) => {
            // Throttle UI/state updates to ~4/sec: a state update per
            // progress event re-renders the whole task list and steals
            // main-thread time from the upload itself on big batches.
            const now = Date.now();
            if (event.lengthComputable && !isStale(id, gen) && (now - lastUiAt >= 250 || event.loaded >= endByte - offset)) {
              lastUiAt = now;
              get().updateTaskProgress(id, offset + event.loaded);
            }
          };
          xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body: xhr.responseText || '' });
          xhr.onerror = () => resolve({ ok: false, status: 0, body: '' });
          xhr.onabort = () => resolve({ ok: false, status: -1, body: '' });
          xhr.send(task.file.slice(offset, endByte));
        });
        if (isStale(id, gen)) return;
        const after = get().tasks.find(t => t.id === id);
        if (!after || after.pausedByUser || after.status === 'paused' || after.status === 'canceled') return;
        if (result.ok || result.status === 308) {
          failures = 0;
          const chunkSecs = Math.max(0.1, (Date.now() - chunkStartedAt) / 1000);
          chunkSize = adaptiveChunkSize(endByte - offset, chunkSecs);
          if (result.ok && endByte >= task.file.size) {
            get().updateTaskProgress(id, task.file.size, true);
            get().setTaskStatus(id, 'completed');
            try { const fid = JSON.parse(result.body || '{}').id; const t = get().tasks.find(x => x.id === id); if (t) maybeAnalyzeUploaded(t.file, t.driveId, fid); } catch {}
            return;
          }
          offset = endByte;
          get().updateTaskProgress(id, offset, true); // Google confirmed this chunk (308)
          continue;
        }
        // Network error / frozen tab / 5xx: re-sync offset with Google and retry.
        failures++;
        chunkSize = Math.max(MIN_CHUNK, chunkSize / 2);
        if (failures > 8) { get().setTaskStatus(id, 'error', 'Network error — tap resume to continue'); return; }
        await new Promise(r => setTimeout(r, Math.min(15000, 1000 * failures)));
        if (isStale(id, gen)) return;
        const q = await queryOffset();
        if (isStale(id, gen)) return;
        if (q === 'done') { get().setTaskStatus(id, 'completed'); dropSession(task.file.name, task.file.size); return; }
        if (q > 0) { offset = q; get().updateTaskProgress(id, offset, true); }
      }
      if (offset >= task.file.size && !isStale(id, gen)) get().setTaskStatus(id, 'completed');
    }
  },

  cancelTask: (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task) {
      bumpGen(id);
      taskTrackers.delete(id); confirmedByTask.delete(id);
      if (task.xhr) task.xhr.abort();
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'canceled', pausedByUser: true } : t)
      }));
      get().pumpQueue();
      reportUploadProgress(get().tasks, true);
    }
  },

  clearCompleted: () => {
    set(state => ({
      tasks: state.tasks.filter(t => t.status !== 'completed' && t.status !== 'canceled')
    }));
  },

  updateTaskProgress: (id, uploadedBytes, confirmed = false) => {
    const now = Date.now();
    const task = get().tasks.find(t => t.id === id);
    if (!task) return;
    // Confirmed bytes drive speed; XHR progress bytes only drive the
    // percentage (browser buffering makes them run ahead of the wire).
    const confirmedSpeed = confirmed
      ? noteConfirmed(id, Math.min(Math.max(0, uploadedBytes), task.totalBytes), now)
      : undefined;
    set(state => ({
      tasks: state.tasks.map(t => {
        if (t.id !== id) return t;
        // Displayed bytes never go backwards (a retry re-sync can report
        // a lower offset while buffered bytes are re-sent).
        const shown = Math.max(t.uploadedBytes, Math.min(Math.max(0, uploadedBytes), t.totalBytes || uploadedBytes));
        const progress = t.totalBytes > 0 ? Math.min(100, Math.round((shown / t.totalBytes) * 100)) : 100;
        const speed = confirmed ? confirmedSpeed : taskTrackers.get(id)?.speedAt(now);
        const confirmedBytes = confirmedByTask.get(id) ?? 0;
        const eta = speed && speed > 0 ? Math.max(0, t.totalBytes - confirmedBytes) / speed : undefined;
        return { ...t, uploadedBytes: shown, progress, speed, eta, lastProgressAt: now };
      })
    }));
    reportUploadProgress(get().tasks);
  },
  setTaskStatus: (id, status, error) => {
    const t0 = get().tasks.find(t => t.id === id);
    if (t0 && (status === 'completed' || status === 'canceled')) dropSession(t0.file.name, t0.file.size);
    const wasFinal = t0 && (t0.status === 'completed' || t0.status === 'error' || t0.status === 'canceled');
    if (status === 'completed' && t0) noteConfirmed(id, t0.totalBytes, Date.now());
    set(state => ({
      tasks: state.tasks.map(t => t.id === id ? {
        ...t, status, error,
        ...(status === 'completed' ? { uploadedBytes: t.totalBytes, progress: 100 } : {}),
        ...(status !== 'uploading' ? { speed: undefined, eta: undefined } : {}),
      } : t)
    }));
    if (status === 'completed' || status === 'error' || status === 'canceled') get().pumpQueue();
    // No per-file toasts (they stacked up on large batches). The compact
    // upload widget + ongoing progress notification show live status, and
    // one summary toast/notification fires when the whole batch finishes.
    if (t0 && !wasFinal && (status === 'completed' || status === 'error')) {
      const tasks = get().tasks;
      const active = tasks.filter(t => t.status === 'pending' || t.status === 'uploading' || t.status === 'paused').length;
      const done = tasks.filter(t => batchIds.has(t.id) && t.status === 'completed').length;
      const failed = tasks.filter(t => batchIds.has(t.id) && t.status === 'error').length;
      if (active > 0) {
        reportUploadProgress(tasks, true);
      } else {
        const body = done === 1 && failed === 0 ? `Upload complete: ${t0.file.name}`
          : failed > 0 && done === 0 ? `Upload failed: ${failed} file${failed === 1 ? '' : 's'} could not be uploaded.`
          : `Uploads finished: ${done} uploaded${failed ? `, ${failed} failed` : ''}.`;
        set({ batchSpeed: undefined, batchEta: undefined });
        notifyDone(failed ? 'Uploads finished' : 'Upload complete', body, failed ? 'error' : 'success', 'uploads');
        clearProgress('uploads');
        backgroundUploadStop();
      }
    }
  }
}));

// If Android froze the tab/app in the background, uploads stall. When the
// user returns (or every 15s), restart any uploading task that has made no
// progress for 20s — the resumable offset query continues where it stopped.
if (typeof document !== 'undefined') {
  const reviveStalled = () => {
    const now = Date.now();
    for (const t of useUploadStore.getState().tasks) {
      if (t.status === 'uploading' && !t.pausedByUser && now - (t.lastProgressAt || 0) > 20000) {
        bumpGen(t.id); // stale loop must not keep uploading after revive
        try { t.xhr?.abort(); } catch { /* ignore */ }
        useUploadStore.setState(state => ({ tasks: state.tasks.map(x => x.id === t.id ? { ...x, status: 'pending' as const } : x) }));
      }
    }
    useUploadStore.getState().pumpQueue();
  };
  // Warn before refresh/close kills an active upload. The resumable
  // session is saved, so after refresh the resume prompt can continue it.
  window.addEventListener('beforeunload', (e) => {
    if (useUploadStore.getState().tasks.some(t => t.status === 'uploading' || t.status === 'pending')) {
      e.preventDefault(); (e as any).returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reviveStalled();
  });
  setInterval(reviveStalled, 15000);
}
