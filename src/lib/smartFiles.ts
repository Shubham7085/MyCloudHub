import { getStorageCategory, isFolder } from './fileUtils';

// One shared dataset + logic for Smart Categories (Dashboard tiles),
// the category list view, and the Duplicate Finder (Analytics).
// Everything reads the same cross-drive recent-files endpoint the
// Dashboard counts from, so a tile count and its opened list always match.

export interface SmartFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime: string;
  thumbnailLink?: string;
  webViewLink?: string;
  driveName?: string;
  driveId: string;
  md5Checksum?: string;
  owners?: { displayName?: string; photoLink?: string }[];
}

export type SmartCategoryKey = 'images' | 'videos' | 'documents' | 'audio' | 'large' | 'duplicates';

export const LARGE_FILE_BYTES = 100 * 1024 * 1024;

export interface DriveFilesProgress {
  files: SmartFile[];
  complete: boolean;
  partial: boolean;
  cached?: boolean;
  failedDrives?: string[];
}

const CACHE_KEY = 'mch-dashboard-cache';
function cachedFiles(): SmartFile[] {
  try {
    const d = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    if (!Array.isArray(d.files) || Date.now() - Number(d.at || 0) > 15 * 60 * 1000) return [];
    return d.files;
  } catch { return []; }
}
function saveCache(files: SmartFile[]) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ files: files.slice(0, 2000), at: Date.now() })); } catch {}
}
async function fetchPage(cursor: string | null): Promise<any> {
  let lastError: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const qs = new URLSearchParams({ paginated: '1', pageSize: '250' });
      if (cursor) qs.set('cursor', cursor);
      const res = await fetch(`/api/drives/all/all?${qs}`, { credentials: 'include', cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error(`Failed to load files (${res.status})`);
      return await res.json();
    } catch (e) {
      lastError = e;
      if (attempt < 2) await new Promise(r => setTimeout(r, 700 * (attempt + 1)));
    } finally { clearTimeout(timer); }
  }
  throw lastError || new Error('Failed to load files');
}

// Progressive cross-drive load: cached files first, then one page from every
// Drive at a time. A slow/failed page never discards files already received.
export async function fetchAllDriveFiles(onProgress?: (p: DriveFilesProgress) => void): Promise<SmartFile[]> {
  const cached = cachedFiles();
  if (cached.length) onProgress?.({ files: cached, complete: false, partial: false, cached: true });
  const byKey = new Map<string, SmartFile>();
  let cursor: string | null = null;
  let partial = false;
  let failedDrives: string[] = [];
  try {
    for (let page = 0; page < 100; page++) {
      const data = await fetchPage(cursor);
      for (const f of (data.files || []) as SmartFile[]) byKey.set(`${f.driveId}:${f.id}`, f);
      partial = partial || !!data.partial;
      failedDrives = [...new Set([...failedDrives, ...(data.failedDrives || [])])];
      const files = [...byKey.values()].sort((a, b) => new Date(b.modifiedTime).getTime() - new Date(a.modifiedTime).getTime());
      const complete = !data.hasMore;
      onProgress?.({ files, complete, partial, failedDrives });
      if (complete) {
        if (!partial && files.length) saveCache(files);
        return files;
      }
      if (!data.nextCursor || data.nextCursor === cursor) throw new Error('Pagination stopped');
      cursor = data.nextCursor;
    }
    throw new Error('Too many pages');
  } catch (e) {
    const files = [...byKey.values()];
    if (files.length) {
      onProgress?.({ files, complete: false, partial: true, failedDrives });
      return files;
    }
    if (cached.length) {
      onProgress?.({ files: cached, complete: false, partial: true, cached: true, failedDrives });
      return cached;
    }
    throw e;
  }
}

export interface DuplicateGroup {
  key: string;
  name: string;
  size: number;
  wasted: number;
  files: SmartFile[];
}

// Duplicate = same content (md5Checksum) OR same normalised name + size.
// Union-find merges both signals so 4 copies never split into 2+2 groups
// (e.g. "IMG.jpg", "IMG (1).jpg" on different drives).
export function normalizeName(name: string): string {
  return name.toLowerCase().trim()
    .replace(/\s*\(\d+\)(?=\.[^.]+$|$)/, '')
    .replace(/\s*-\s*copy(?=\.[^.]+$|$)/i, '')
    .replace(/\s+copy(?=\.[^.]+$|$)/i, '')
    .replace(/[_\s]+/g, ' ');
}
export function findDuplicateGroups(files: SmartFile[]): DuplicateGroup[] {
  const list = files.filter(f => !isFolder(f.mimeType) && f.size && f.size !== '0');
  const parent = list.map((_, i) => i);
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  const byMd5 = new Map<string, number>(), byName = new Map<string, number>();
  list.forEach((f, i) => {
    if (f.md5Checksum) {
      const k = `${f.md5Checksum}|${f.size}`;
      if (byMd5.has(k)) union(i, byMd5.get(k)!); else byMd5.set(k, i);
    }
    const nk = `${normalizeName(f.name)}|${f.size}`;
    if (byName.has(nk)) union(i, byName.get(nk)!); else byName.set(nk, i);
  });
  const groups = new Map<number, SmartFile[]>();
  list.forEach((f, i) => { const r = find(i); groups.set(r, [...(groups.get(r) || []), f]); });
  return [...groups.values()]
    .filter(g => g.length > 1)
    .map(g => {
      const size = parseInt(g[0].size || '0', 10) || 0;
      const name = [...g].sort((a, b) => a.name.length - b.name.length)[0].name;
      return { key: `${normalizeName(name)}|${size}|${g[0].md5Checksum || ''}`, name, size, wasted: size * (g.length - 1), files: g };
    })
    .sort((a, b) => b.wasted - a.wasted);
}

export function filterByCategory(files: SmartFile[], category: SmartCategoryKey): SmartFile[] {
  const nonFolders = files.filter(f => !isFolder(f.mimeType));
  switch (category) {
    case 'large':
      return nonFolders.filter(f => (f.size ? parseInt(f.size, 10) : 0) >= LARGE_FILE_BYTES);
    case 'duplicates':
      return findDuplicateGroups(files).flatMap(g => g.files);
    default:
      return nonFolders.filter(f => getStorageCategory(f.mimeType) === category);
  }
}

// Move to trash (restorable for 30 days). Caller MUST confirm first —
// this cannot be undone.
export async function trashFile(file: SmartFile): Promise<boolean> {
  const res = await fetch(`/api/drives/${file.driveId}/files/${file.id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return res.ok;
}

export async function batchDeleteFiles(driveId: string, fileIds: string[]): Promise<{ deleted: string[]; failed: string[] }> {
  const res = await fetch(`/api/drives/${driveId}/files/batch-delete`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileIds }),
  });
  if (!res.ok) return { deleted: [], failed: fileIds };
  const data = await res.json().catch(() => ({}));
  return { deleted: data.deleted || [], failed: data.failed || [] };
}
