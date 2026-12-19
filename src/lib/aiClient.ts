import { usePrefsStore } from '../store/prefsStore';
import { driveThumbUrl } from './fileUtils';

// Downscale to a small JPEG (max 512px) in the browser so only a thumbnail
// ever leaves the device for AI analysis — never the original photo.
export async function smallJpegBase64(source: Blob): Promise<string> {
  const bmp = await createImageBitmap(source);
  const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  const blob: Blob = await new Promise(r => canvas.toBlob(b => r(b!), 'image/jpeg', 0.72));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
  return btoa(bin);
}

export interface AiResult { tags: string[]; caption: string; ocrText: string; }

export async function analyzeImageFile(file: { id: string; driveId: string; name: string; mimeType: string; size?: string }, localFile?: File): Promise<AiResult> {
  let blob: Blob;
  if (localFile) blob = localFile;
  else {
    const url = driveThumbUrl(file.driveId, file.id, 512);
    if (!url) throw new Error('Thumbnail nahi mila');
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('Photo load nahi hui');
    blob = await res.blob();
  }
  const imageBase64 = await smallJpegBase64(blob);
  const res = await fetch('/api/drives/ai/analyze', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ driveId: file.driveId, fileId: file.id, name: file.name, mimeType: file.mimeType, size: file.size || '', imageBase64 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err: any = new Error(data.error || 'AI analyze nahi ho paya'); err.code = data.code || ''; err.status = res.status; throw err; }
  return data.ai as AiResult;
}

// Keys `${driveId}_${fileId}` of photos already AI-tagged (bulk skip list).
export async function fetchAiIndexed(): Promise<Set<string>> {
  const res = await fetch('/api/drives/ai/indexed', { credentials: 'include' });
  if (!res.ok) return new Set();
  const data = await res.json().catch(() => ({}));
  return new Set<string>(data.indexed || []);
}

// Gemini free-quota / app rate-limit — bulk run should pause, not fail.
export function isQuotaError(e: any): boolean {
  return e?.status === 429 || e?.code === 'GEMINI_429' || /free limit|rate limit|too many/i.test(String(e?.message || ''));
}

// Fire-and-forget after a successful image upload, only if the user turned
// AI on in Profile. Failures are silent — upload already succeeded.
export function maybeAnalyzeUploaded(localFile: File, driveId: string, uploadedId?: string) {
  if (!uploadedId || !localFile.type.startsWith('image/')) return;
  if (!usePrefsStore.getState().aiEnabled) return;
  analyzeImageFile({ id: uploadedId, driveId, name: localFile.name, mimeType: localFile.type, size: String(localFile.size) }, localFile).catch(() => {});
}
