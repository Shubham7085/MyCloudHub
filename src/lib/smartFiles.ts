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
  owners?: { displayName?: string; photoLink?: string }[];
}

export type SmartCategoryKey = 'images' | 'videos' | 'documents' | 'audio' | 'large' | 'duplicates';

export const LARGE_FILE_BYTES = 100 * 1024 * 1024;

export async function fetchAllDriveFiles(): Promise<SmartFile[]> {
  const res = await fetch('/api/drives/all/all', { credentials: 'include' });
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

// Duplicate = same file name (case-insensitive) AND same size,
// across any connected drives. Used by tile count, category view
// and Analytics so all three always agree.
export function findDuplicateGroups(files: SmartFile[]): DuplicateGroup[] {
  const byKey = new Map<string, SmartFile[]>();
  files.filter(f => !isFolder(f.mimeType)).forEach(f => {
    const key = `${f.name.toLowerCase()}|${f.size || ''}`;
    byKey.set(key, [...(byKey.get(key) || []), f]);
  });
  return [...byKey.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => {
      const size = list[0].size ? parseInt(list[0].size, 10) : 0;
      return { key, name: list[0].name, size, wasted: size * (list.length - 1), files: list };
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

// Existing backend delete endpoint — moves the file to Drive trash
// (recoverable), never permanent. Caller must confirm with the user first.
export async function trashFile(file: SmartFile): Promise<boolean> {
  const res = await fetch(`/api/drives/${file.driveId}/files/${file.id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return res.ok;
}
