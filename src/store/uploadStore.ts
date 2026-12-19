import { create } from 'zustand';
import { toast } from './toastStore';
import { maybeAnalyzeUploaded } from '../lib/aiClient';

export const MAX_UPLOAD_FILES = 1000;
export const UPLOAD_CONCURRENCY = 4;
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // multiple of 256 KB (Drive requirement)
const LARGE_FILE_BYTES = 20 * 1024 * 1024;
// Large files: max 2 at once so each gets full bandwidth; small files: 4.
export const uploadSlotsFor = (tasks: UploadTask[]) => {
  const active = tasks.filter(t => t.status === 'uploading');
  const largeActive = active.filter(t => t.file.size > LARGE_FILE_BYTES).length;
  return { total: UPLOAD_CONCURRENCY - active.length, large: 2 - largeActive };
};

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
// AI tagging waits until the upload queue is idle so it never steals bandwidth.
const speedSamples = new Map<string, { bytes: number; at: number }>();
const aiQueue: Array<() => void> = [];
let aiTimer: ReturnType<typeof setInterval> | undefined;
const deferAiUntilIdle = (fn: () => void) => {
  aiQueue.push(fn);
  if (aiTimer) return;
  aiTimer = setInterval(() => {
    if (useUploadStore.getState().tasks.some(t => t.status === 'uploading' || t.status === 'pending')) return;
    clearInterval(aiTimer); aiTimer = undefined;
    aiQueue.splice(0).forEach(f => { try { f(); } catch {} });
  }, 1500);
};
const dropSession = (name: string, size: number) => { try { localStorage.setItem(LS_KEY, JSON.stringify(getSavedSessions().filter(y => !(y.name === name && y.size === size)))); } catch {} };

export const useUploadStore = create<UploadState>((set, get) => ({
  tasks: [],

  addTask: (file, driveId, folderId) => { get().addTasks([file], driveId, folderId); },

  addTasks: (files, driveId, folderId) => {
    const accepted = files.slice(0, MAX_UPLOAD_FILES);
    const skipped = files.length - accepted.length;
    if (skipped > 0) toast(`A maximum of ${MAX_UPLOAD_FILES} files can be uploaded at once. ${skipped} file${skipped === 1 ? '' : 's'} were skipped — select them again later.`, 'error');
    if (!accepted.length) return { added: 0, skipped };
    const saved = getSavedSessions();
    const newTasks: UploadTask[] = accepted.map(file => ({
      id: crypto.randomUUID(), file, driveId, folderId,
      progress: 0, status: 'pending', uploadedBytes: 0, totalBytes: file.size,
      uploadUrl: saved.find(x => x.name === file.name && x.size === file.size)?.uploadUrl,
    }));
    if (newTasks.some(t => t.uploadUrl)) toast('The earlier upload will resume from where it stopped.', 'info');
    set(state => ({ tasks: [...state.tasks, ...newTasks] }));
    if (accepted.length > UPLOAD_CONCURRENCY) toast(`${accepted.length} files queued — uploading ${UPLOAD_CONCURRENCY} at a time.`, 'info');
    get().pumpQueue();
    return { added: accepted.length, skipped };
  },

  pumpQueue: () => {
    const tasks = get().tasks;
    let { total, large } = uploadSlotsFor(tasks);
    if (total <= 0) return;
    for (const t of tasks.filter(t => t.status === 'pending')) {
      if (total <= 0) break;
      if (t.file.size > LARGE_FILE_BYTES && large <= 0) continue;
      total--; if (t.file.size > LARGE_FILE_BYTES) large--;
      void get().resumeTask(t.id);
    }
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
    }
  },

  resumeTask: async (id) => {
    const task = get().tasks.find(t => t.id === id);
    if (task && (task.status === 'paused' || task.status === 'pending' || task.status === 'error')) {
      const slotsNow = uploadSlotsFor(get().tasks); if (slotsNow.total <= 0 || (task.file.size > LARGE_FILE_BYTES && slotsNow.large <= 0)) {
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
      set(state => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, startTime: Date.now(), uploadedBytes: offset } : t) }));
      // Chunked resumable upload straight to Google Drive (no server hop).
      // 8 MB chunks keep the pipe full; pause/cancel abort the current chunk.
      const total = task.file.size;
      let lastProgressAt = 0;
      const sendChunk = (from: number): Promise<void> => new Promise((resolve, reject) => {
        if (get().tasks.find(t => t.id === id)?.status !== 'uploading') return resolve();
        const end = Math.min(total, from + UPLOAD_CHUNK_BYTES);
        const xhr = new XMLHttpRequest();
        set(state => ({ tasks: state.tasks.map(t => t.id === id ? { ...t, xhr } : t) }));
        xhr.open('PUT', uploadUrl!, true);
        if (total > 0) xhr.setRequestHeader('Content-Range', `bytes ${from}-${end - 1}/${total}`);
        xhr.upload.onprogress = (event) => {
          const now = Date.now();
          if (event.lengthComputable && now - lastProgressAt > 200) { lastProgressAt = now; get().updateTaskProgress(id, from + event.loaded); }
        };
        xhr.onload = () => {
          if (xhr.status === 308) { // chunk accepted, more to go
            const range = xhr.getResponseHeader('Range');
            const next = range ? parseInt(range.split('-')[1], 10) + 1 : end;
            get().updateTaskProgress(id, next);
            resolve(sendChunk(next));
          } else if (xhr.status >= 200 && xhr.status < 300) {
            get().updateTaskProgress(id, total);
            get().setTaskStatus(id, 'completed');
            try { const fid = JSON.parse(xhr.responseText || '{}').id; const t = get().tasks.find(x => x.id === id); if (t) deferAiUntilIdle(() => maybeAnalyzeUploaded(t.file, t.driveId, fid)); } catch {}
            resolve();
          } else reject(new Error('Upload failed'));
        };
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.onabort = () => resolve();
        xhr.send(task.file.slice(from, end));
      });
      try { await sendChunk(offset); } catch (err: any) {
        if (get().tasks.find(t => t.id === id)?.status === 'uploading') get().setTaskStatus(id, 'error', err?.message || 'Upload failed');
      }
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
          let speed = t.speed;
          let eta = t.eta;
          const prev = speedSamples.get(id);
          if (prev && now - prev.at >= 300 && uploadedBytes > prev.bytes) {
            const instant = (uploadedBytes - prev.bytes) / ((now - prev.at) / 1000);
            speed = speed ? speed * 0.6 + instant * 0.4 : instant; // smoothed current speed
            speedSamples.set(id, { bytes: uploadedBytes, at: now });
          } else if (!prev) speedSamples.set(id, { bytes: uploadedBytes, at: now });
          if (speed && speed > 0) eta = (t.totalBytes - uploadedBytes) / speed;
          return { ...t, uploadedBytes, progress, speed, eta };
        }
        return t;
      })
    }));
  },

  setTaskStatus: (id, status, error) => {
    const t0 = get().tasks.find(t => t.id === id);
    if (t0 && (status === 'completed' || status === 'canceled')) dropSession(t0.file.name, t0.file.size);
    set(state => ({
      tasks: state.tasks.map(t => t.id === id ? { ...t, status, error } : t)
    }));
    if (status === 'completed' || status === 'error' || status === 'canceled') get().pumpQueue();
  }
}));
