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

export async function fetchAllDriveFiles(): Promise<SmartFile[]> {
  const res = await fetch('/api/drives/all/all', { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load files');
  const data = await res.json();
  return (data.files || []) as SmartFile[];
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

// Permanent delete (user's choice: no trash). Caller MUST confirm first —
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
