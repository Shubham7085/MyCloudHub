import { Folder, File as FileIcon, ImageIcon, Video, Music, Archive, FileText } from 'lucide-react';
import React from 'react';

export const formatSize = (bytesStr?: string | number) => {
  if (bytesStr === undefined || bytesStr === null || bytesStr === '') return '--';
  const bytes = typeof bytesStr === 'string' ? parseInt(bytesStr, 10) : bytesStr;
  if (!bytes) return '0 B';
  const tb = bytes / (1024 * 1024 * 1024 * 1024);
  if (tb >= 1) return `${tb.toFixed(tb >= 10 ? 0 : 1)} TB`;
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
};

export const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  // e.g. "19 Dec 2026, 5:21 pm"
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })
    + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
};

export const getFileIcon = (mimeType: string) => {
  if (!mimeType) return React.createElement(FileIcon, { className: "w-5 h-5 text-slate-500" });
  if (mimeType.includes('folder')) return React.createElement(Folder, { className: "w-5 h-5 text-blue-500 fill-blue-500/20" });
  if (mimeType.includes('image')) return React.createElement(ImageIcon, { className: "w-5 h-5 text-emerald-500" });
  if (mimeType.includes('video')) return React.createElement(Video, { className: "w-5 h-5 text-rose-500" });
  if (mimeType.includes('audio')) return React.createElement(Music, { className: "w-5 h-5 text-amber-500" });
  if (mimeType.includes('zip') || mimeType.includes('archive') || mimeType.includes('rar') || mimeType.includes('tar')) return React.createElement(Archive, { className: "w-5 h-5 text-orange-500" });
  if (mimeType.includes('pdf') || mimeType.includes('document') || mimeType.includes('word')) return React.createElement(FileText, { className: "w-5 h-5 text-indigo-500" });
  return React.createElement(FileIcon, { className: "w-5 h-5 text-slate-500" });
};

// "1 file" / "2 files" — never "1 files".
export const plural = (n: number, singular: string, pluralForm?: string) =>
  n === 1 ? singular : (pluralForm || `${singular}s`);
export const countLabel = (n: number, singular: string, pluralForm?: string) =>
  `${n.toLocaleString('en-IN')} ${plural(n, singular, pluralForm)}`;

export const isFolder = (mimeType: string) => mimeType === 'application/vnd.google-apps.folder';

// Files the in-app viewer can actually show/play. Audio and documents must
// open the viewer too — sending them to the Drive webViewLink leaves phone
// users on a blank/account-chooser page where nothing plays or previews.
export const isPreviewableFile = (mimeType?: string, name?: string) => {
  const mime = (mimeType || '').toLowerCase();
  const ext = (name?.split('.').pop() || '').toLowerCase();
  return mime.includes('image') || mime.includes('video') || mime.includes('audio')
    || mime === 'application/pdf' || mime.startsWith('text/')
    || ['application/json', 'application/xml', 'application/javascript'].includes(mime)
    || /officedocument|msword|ms-excel|ms-powerpoint|opendocument|google-apps\.(document|spreadsheet|presentation)/.test(mime)
    || ['mp3','m4a','aac','wav','ogg','opus','flac','amr','pdf','txt','md','csv','log','json','xml','doc','docx','xls','xlsx','ppt','pptx','odt','ods','odp','rtf'].includes(ext);
};


// Buckets used by the Storage Breakdown widgets on the Dashboard.
export type StorageCategory = 'documents' | 'images' | 'videos' | 'audio' | 'archives' | 'other';

export const getStorageCategory = (mimeType?: string): StorageCategory => {
  if (!mimeType) return 'other';
  if (mimeType.includes('image')) return 'images';
  if (mimeType.includes('video')) return 'videos';
  if (mimeType.includes('audio')) return 'audio';
  if (mimeType.includes('zip') || mimeType.includes('archive') || mimeType.includes('rar') || mimeType.includes('tar') || mimeType.includes('7z') || mimeType.includes('gzip')) return 'archives';
  if (
    mimeType.includes('pdf') ||
    mimeType.includes('document') ||
    mimeType.includes('word') ||
    mimeType.includes('text') ||
    mimeType.includes('spreadsheet') ||
    mimeType.includes('presentation')
  ) return 'documents';
  return 'other';
};

// Type union used by <RecentFileItem />.
export const getRecentFileType = (mimeType?: string): 'folder' | 'document' | 'image' | 'video' | 'other' => {
  if (!mimeType) return 'other';
  if (isFolder(mimeType)) return 'folder';
  if (mimeType.includes('image')) return 'image';
  if (mimeType.includes('video')) return 'video';
  if (mimeType.includes('pdf') || mimeType.includes('document') || mimeType.includes('word') || mimeType.includes('text') || mimeType.includes('spreadsheet') || mimeType.includes('presentation')) return 'document';
  return 'other';
};

// Google converts HEIC/HEIF/TIFF to JPEG in its thumbnail service; raw
// stream bytes of those formats cannot be decoded by browsers.
export const needsThumbPreview = (mimeType?: string, name?: string) =>
  /heic|heif|tiff/i.test(mimeType || '') || /\.(heic|heif|tif|tiff)$/i.test(name || '');
export const driveThumbUrl = (driveId?: string, fileId?: string, size = 400, vaultToken?: string) =>
  driveId && fileId ? `/api/drives/${driveId}/files/${fileId}/thumbnail?size=${size}${vaultToken ? `&vt=${encodeURIComponent(vaultToken)}` : ''}` : undefined;
// Fast path: load Google's thumbnail CDN directly from the browser (no
// server proxy hop). Proxy only for HEIC/HEIF/TIFF or missing thumbnailLink.
export const directThumbUrl = (f: {thumbnailLink?: string; driveId?: string; id: string; mimeType?: string; name?: string; vaultToken?: string}, size = 400) => {
  if (!needsThumbPreview(f.mimeType, f.name) && f.thumbnailLink)
    return f.thumbnailLink.replace(/=s\d+(-c)?$/, `=s${size}`);
  return driveThumbUrl(f.driveId, f.id, size, f.vaultToken) || f.thumbnailLink?.replace(/=s\d+(-c)?$/, `=s${size}`);
};
