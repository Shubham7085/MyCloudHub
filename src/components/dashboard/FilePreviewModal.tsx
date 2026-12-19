import { AnimatePresence, motion } from 'motion/react';
import { X as CloseIcon, ExternalLink, File as FileIcon, ArrowLeft, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useEffect, useRef, useState, useCallback, type TouchEvent as ReactTouchEvent } from 'react';
import { Button } from '../ui/Button';
import { needsThumbPreview, driveThumbUrl, formatSize, formatDate } from '../../lib/fileUtils';

export interface PreviewableFile {
  id: string; name: string; mimeType?: string; size?: string;
  thumbnailLink?: string; webViewLink?: string; driveId?: string; modifiedTime?: string;
}
interface Props { file: PreviewableFile | null; files?: PreviewableFile[]; onClose: () => void; }

const streamUrlOf = (f: PreviewableFile) => f.driveId ? `/api/drives/${f.driveId}/files/${f.id}/stream` : undefined;
// HEIC/HEIF/TIFF: Google thumbnail (converted JPEG). Others: original stream.
const imageSrcOf = (f: PreviewableFile) =>
  needsThumbPreview(f.mimeType, f.name)
    ? (driveThumbUrl(f.driveId, f.id, 1600) || f.thumbnailLink?.replace(/=s\d+(-c)?$/, '=s1600'))
    : (streamUrlOf(f) || driveThumbUrl(f.driveId, f.id, 1600) || f.thumbnailLink?.replace(/=s\d+(-c)?$/, '=s1600'));

export function FilePreviewModal({ file, files, onClose }: Props) {
  const list = files && files.length ? files : (file ? [file] : []);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  const touchRef = useRef<{ x: number; y: number; dist: number } | null>(null);
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (!file) return;
    const i = list.findIndex(f => f.id === file.id && f.driveId === file.driveId);
    setIndex(i >= 0 ? i : 0); setZoom(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, file?.driveId]);

  useEffect(() => {
    if (!file) return;
    window.history.pushState({ ...(window.history.state || {}), mchPreview: file.id }, '');
    pushedRef.current = true;
    const onPop = () => { pushedRef.current = false; onCloseRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!file]);

  const go = useCallback((dir: number) => {
    setZoom(1);
    setIndex(i => Math.min(list.length - 1, Math.max(0, i + dir)));
  }, [list.length]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, go]);

  // Preload neighbours so swipe feels instant.
  useEffect(() => {
    [index - 1, index + 1].forEach(i => {
      const f = list[i];
      if (f?.mimeType?.includes('image')) { const img = new Image(); img.src = imageSrcOf(f) || ''; }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, list.length]);

  if (!file || !list.length) return null;
  const current = list[Math.min(index, list.length - 1)] || file;
  const isImage = current.mimeType?.includes('image');
  const isVideo = current.mimeType?.includes('video');
  const isDoc = /pdf|text\/|application\/json/.test(current.mimeType || '');
  const handleClose = () => {
    if (pushedRef.current && (window.history.state as any)?.mchPreview) window.history.back();
    else onClose();
  };
  const imgSrc = failed[current.id]
    ? (driveThumbUrl(current.driveId, current.id, 1600) || current.thumbnailLink?.replace(/=s\d+(-c)?$/, '=s1600'))
    : imageSrcOf(current);

  const onTouchStart = (e: ReactTouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
      touchRef.current = { x: 0, y: 0, dist: Math.hypot(dx, dy) };
    } else touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dist: 0 };
  };
  const onTouchMove = (e: ReactTouchEvent) => {
    if (e.touches.length === 2 && touchRef.current?.dist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
      setZoom(Math.min(4, Math.max(1, Math.hypot(dx, dy) / touchRef.current.dist)));
    }
  };
  const onTouchEnd = (e: ReactTouchEvent) => {
    const t = touchRef.current; touchRef.current = null;
    if (!t || zoom > 1.05) return;
    const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
  };
  const onTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) setZoom(z => (z > 1 ? 1 : 2.5));
    lastTapRef.current = now;
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] bg-black/95 select-none" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between gap-2 p-3 bg-gradient-to-b from-black/70 to-transparent">
          <Button variant="ghost" className="text-white hover:bg-white/20 gap-1.5 h-10 pl-2.5 pr-3.5 rounded-full bg-white/10" onClick={handleClose} aria-label="Back">
            <ArrowLeft className="w-5 h-5" /> Back
          </Button>
          <span className="text-white/90 text-sm font-semibold">{index + 1} / {list.length}</span>
          <div className="flex items-center gap-1">
            {current.driveId && (
              <Button variant="ghost" size="icon" className="text-white hover:bg-white/20 w-10 h-10 rounded-full" aria-label="Download"
                onClick={() => window.open(`/api/drives/${current.driveId}/files/${current.id}/download`, '_blank')}>
                <Download className="w-5 h-5" />
              </Button>
            )}
            {current.webViewLink && (
              <Button variant="ghost" className="text-white hover:bg-white/20 gap-2 hidden sm:flex" onClick={() => window.open(current.webViewLink, '_blank')}>
                <ExternalLink className="w-4 h-4" /> Open in Drive
              </Button>
            )}
            <Button variant="ghost" size="icon" className="text-white hover:bg-white/20 w-10 h-10 rounded-full" onClick={handleClose} aria-label="Close">
              <CloseIcon className="w-6 h-6" />
            </Button>
          </div>
        </div>

        <div className="absolute inset-0 flex items-center justify-center overflow-hidden" onClick={onTap}>
          {isImage ? (
            <motion.img key={current.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}
              src={imgSrc} alt={current.name} draggable={false} referrerPolicy="no-referrer"
              onError={() => setFailed(f => ({ ...f, [current.id]: true }))}
              style={{ transform: `scale(${zoom})` }}
              className="max-w-full max-h-[86vh] object-contain shadow-2xl transition-transform duration-200" />
          ) : isVideo && streamUrlOf(current) ? (
            <video key={current.id} src={streamUrlOf(current)} poster={driveThumbUrl(current.driveId, current.id, 800)}
              controls autoPlay playsInline className="max-w-full max-h-[86vh] shadow-2xl" />
          ) : isDoc && streamUrlOf(current) ? (
            <iframe key={current.id} src={streamUrlOf(current)} title={current.name} className="w-[94vw] h-[82vh] rounded-2xl bg-white shadow-2xl" />
          ) : (
            <div className="flex flex-col items-center gap-4 text-white/80 px-6 text-center">
              <FileIcon className="w-16 h-16" /><p>Preview isn't available for this file type.</p>
              {current.webViewLink && <Button variant="secondary" className="gap-2" onClick={() => window.open(current.webViewLink, '_blank')}><ExternalLink className="w-4 h-4" /> Open in Drive instead</Button>}
            </div>
          )}
        </div>

        {index > 0 && (
          <button aria-label="Previous" onClick={() => go(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur"><ChevronLeft className="w-6 h-6" /></button>
        )}
        {index < list.length - 1 && (
          <button aria-label="Next" onClick={() => go(1)} className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur"><ChevronRight className="w-6 h-6" /></button>
        )}

        <div className="absolute bottom-0 left-0 right-0 z-10 text-center text-white bg-gradient-to-t from-black/70 to-transparent px-4 pt-8 pb-4 pointer-events-none">
          <p className="font-medium truncate">{current.name}</p>
          <p className="text-sm opacity-75 mt-0.5">{formatSize(current.size)}{current.modifiedTime ? ` · ${formatDate(current.modifiedTime)}` : ''}</p>
        </div>
      </div>
    </AnimatePresence>
  );
}
