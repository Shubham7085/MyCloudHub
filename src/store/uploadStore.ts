import { create } from 'zustand';
import { toast } from './toastStore';
import { maybeAnalyzeUploaded } from '../lib/aiClient';
import { notifyDone, notifyProgress, notifySystem, clearProgress, fmtBytes, fmtEta } from '../lib/notify';
import { useDriveStore } from './driveStore';
import { pickUploadDrive, isOverCap } from '../lib/driveCap';

export const MAX_UPLOAD_FILES = 1000;
export const UPLOAD_CONCURRENCY = 4;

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
}

interface UploadState {
  tasks: UploadTask[];
  addTask: (file: File, driveId: string, folderId: string) => void;
  addTasks: (files: File[], driveId: string, folderId: string) => { added: number; skipped: number };
  pumpQueue: () => void;
  removeTask: (id: string) => void;
  pauseTask: (id: string) => void;
  resumeTask: (id: string) => void;
  cancelTask: (id: string) => void;
  clearCompleted: () => void;
  updateTaskProgress: (id: string, uploadedBytes: number) => void;
  setTaskStatus: (id: string, status: UploadTask['status'], error?: string) => void;
}

export interface SavedSession { name: string; size: number; type: string; driveId: string; folderId: string; uploadUrl: string; savedAt: number; }
const LS_KEY = 'mch-upload-sessions';
export const getSavedSessions = (): SavedSession[] => { try { return (JSON.parse(localStorage.getItem(LS_KEY) || '[]') as SavedSession[]).filter(x => Date.now() - x.savedAt < 7 * 86400000); } catch { return []; } };
const saveSession = (x: SavedSession) => { try { localStorage.setItem(LS_KEY, JSON.stringify([...getSavedSessions().filter(y => !(y.name === x.name && y.size === x.size)), x].slice(-50))); } catch {} };
const dropSession = (name: string, size: number) => { try { localStorage.setItem(LS_KEY, JSON.stringify(getSavedSessions().filter(y => !(y.name === name && y.size === size)))); } catch {} };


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
  const speed = batch.filter(t => t.status === 'uploading').reduce((a, t) => a + (t.speed || 0), 0);
  const eta = speed > 0 ? (total - uploaded) / speed : undefined;
  const paused = !batch.some(t => t.status === 'uploading') && batch.some(t => t.status === 'paused');
  const title = paused ? 'Upload paused' : batch.length === 1 ? `Uploading ${batch[0].file.name}` : 'Uploading files';
  const body = `${pct}% · ${fmtBytes(uploaded)} of ${fmtBytes(total)} · ${done} of ${batch.length} file${batch.length === 1 ? '' : 's'} done${failed ? ` · ${failed} failed` : ''}${speed > 0 && !paused ? ` · ${fmtBytes(speed)}/s` : ''}${paused ? '' : fmtEta(eta)}`;
  notifyProgress('uploads', title, body, pct, force);
}

export const useUploadStore = create<UploadState>((set, get) => ({
  tasks: [],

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
    if (!get().tasks.some(t => t.status === 'pending' || t.status === 'uploading' || t.status === 'paused')) batchIds = new Set();
    newTasks.forEach(t => batchIds.add(t.id));
    set(state => ({ tasks: [...state.tasks, ...newTasks] }));
    get().pumpQueue();
    reportUploadProgress(get().tasks, true);
    return { added: newTasks.length, skipped: skipped + capSkipped };
  },

  pumpQueue: () => {
    const tasks = get().tasks;
    const uploading = tasks.filter(t => t.status === 'uploading').length;
    const slots = UPLOAD_CONCURRENCY - uploading;
    if (slots <= 0) return;
    tasks.filter(t => t.status === 'pending').slice(0, slots).forEach(t => { void get().resumeTask(t.id); });
  },

  removeTask: (id) => {
    set(state => ({ tasks: state.tasks.filter(t => t.id !== id) }));
  },

  pauseTask: (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task && task.status === 'uploading') {
      if (task.xhr) {
        task.xhr.abort(); // Abort current chunk/upload
      }
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'paused' } : t)
      }));
      get().pumpQueue();
      reportUploadProgress(get().tasks, true);
    }
  },

  resumeTask: async (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task && (task.status === 'paused' || task.status === 'pending' || task.status === 'error')) {
      if (get().tasks.filter(t => t.status === 'uploading').length >= UPLOAD_CONCURRENCY) {
        set(state => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'pending' } : t) }));
        return;
      }
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'uploading' } : t)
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
          uploadUrl = data.uploadUrl;

          // Save uploadUrl in case we need to resume later
          set(state => ({
            tasks: state.tasks.map(t => t.id === id ? { ...t, uploadUrl } : t)
          }));
          saveSession({ name: task.file.name, size: task.file.size, type: task.file.type, driveId: task.driveId, folderId: task.folderId, uploadUrl, savedAt: Date.now() });
        } catch (err: any) {
          get().setTaskStatus(id, 'error', err?.message || 'Session error');
          return;
        }
      }

      if (!uploadUrl) {
        get().setTaskStatus(id, 'error', 'No upload URL');
        return;
      }

      if (uploadUrl === 'mock-upload-url') {
        // Fallback for mock demo user
        setTimeout(() => get().setTaskStatus(id, 'completed'), 1000);
        return;
      }

      const xhr = new XMLHttpRequest();
      
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, xhr, startTime: Date.now() } : t)
      }));

      // In a real resumable upload, we should query the current status if we are resuming.
      // For simplicity, if we are starting fresh or resuming from 0, we PUT the whole file.
      // If we want true resume, we'd do a PUT with Content-Range to check status first.
      
      // True resume: ask Google how many bytes it already has.
      let offset = 0;
      if (task.uploadedBytes > 0 || getSavedSessions().some(x => x.uploadUrl === uploadUrl)) {
        try {
          const q = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes */${task.file.size}` } });
          const range = q.headers.get('Range');
          if (q.status === 308 && range) offset = parseInt(range.split('-')[1], 10) + 1;
          else if (q.status >= 200 && q.status < 300) { get().setTaskStatus(id, 'completed'); dropSession(task.file.name, task.file.size); return; }
        } catch {}
      }
      xhr.open('PUT', uploadUrl, true);
      if (offset > 0) xhr.setRequestHeader('Content-Range', `bytes ${offset}-${task.file.size - 1}/${task.file.size}`);
      // Note: We don't need credentials for the upload URL as it has a token embedded
      
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          get().updateTaskProgress(id, offset + event.loaded);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          get().setTaskStatus(id, 'completed');
          try { const fid = JSON.parse(xhr.responseText || '{}').id; const t = get().tasks.find(x => x.id === id); if (t) maybeAnalyzeUploaded(t.file, t.driveId, fid); } catch {}
        } else {
          get().setTaskStatus(id, 'error', 'Upload failed');
        }
      };

      xhr.onerror = () => {
        get().setTaskStatus(id, 'error', 'Network error');
      };

      xhr.send(offset > 0 ? task.file.slice(offset) : task.file);
    }
  },

  cancelTask: (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task) {
      if (task.xhr) task.xhr.abort();
      set(state => ({
        tasks: state.tasks.map(t => t.id === id ? { ...t, status: 'canceled' } : t)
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

  updateTaskProgress: (id, uploadedBytes) => {
    set(state => ({
      tasks: state.tasks.map(t => {
        if (t.id === id) {
          const progress = t.totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / t.totalBytes) * 100)) : 100;
          const now = Date.now();
          const elapsed = (now - (t.startTime || now)) / 1000;
          let speed = t.speed;
          let eta = t.eta;
          if (elapsed > 0.5) { // Only calculate after 0.5s to avoid infinity
            speed = uploadedBytes / elapsed;
            if (speed > 0) {
              eta = (t.totalBytes - uploadedBytes) / speed;
            }
          }
          return { ...t, uploadedBytes, progress, speed, eta };
        }
        return t;
      })
    }));
    reportUploadProgress(get().tasks);
  },

  setTaskStatus: (id, status, error) => {
    const t0 = get().tasks.find(t => t.id === id);
    if (t0 && (status === 'completed' || status === 'canceled')) dropSession(t0.file.name, t0.file.size);
    const wasFinal = t0 && (t0.status === 'completed' || t0.status === 'error' || t0.status === 'canceled');
    set(state => ({
      tasks: state.tasks.map(t => t.id === id ? { ...t, status, error } : t)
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
        notifyDone(failed ? 'Uploads finished' : 'Upload complete', body, failed ? 'error' : 'success', 'uploads');
        clearProgress('uploads');
      }
    }
  }
}));
