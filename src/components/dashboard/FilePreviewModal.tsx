import { AnimatePresence, motion } from 'motion/react';
import { X as CloseIcon, ExternalLink, File as FileIcon, ArrowLeft, ChevronLeft, ChevronRight, Download, Image as ImageIcon, Share2, Trash2, Edit2, Star, Lock, Play, Pause, SkipBack, SkipForward, Music, Repeat, Shuffle, FileText } from 'lucide-react';
import { addToVault } from '../../lib/vault';
import { toast, confirmDialog, promptDialog } from '../../store/toastStore';
import { downloadWithNotification } from '../../lib/download';
import { useEffect, useRef, useState, useCallback, type TouchEvent as ReactTouchEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { Button } from '../ui/Button';
import { needsThumbPreview, driveThumbUrl, directThumbUrl, formatSize, formatDate } from '../../lib/fileUtils';
import { useDriveStore } from '../../store/driveStore';
import { haptic } from '../../lib/haptics';

export interface PreviewableFile {
  id: string; name: string; mimeType?: string; size?: string;
  thumbnailLink?: string; webViewLink?: string; driveId?: string; modifiedTime?: string;
  aiCaption?: string; aiTags?: string[]; starred?: boolean; vaultToken?: string; inVault?: boolean;
}
interface Props { file: PreviewableFile | null; files?: PreviewableFile[]; onClose: () => void; }

const streamUrlOf = (f: PreviewableFile, compat = false) => {
  if (!f.driveId) return undefined;
  const q = new URLSearchParams();
  if (f.vaultToken) q.set('vt', f.vaultToken);
  if (compat) q.set('compat', '1');
  const qs = q.toString();
  return `/api/drives/${f.driveId}/files/${f.id}/stream${qs ? `?${qs}` : ''}`;
};
// Progressive loading: instant small thumbnail (already cached from list),
// then a ~1600px medium preview. The original (often 12-17MB PNG) loads
// only on HD tap or deep zoom - never just to open the viewer.
const thumbSrcOf = (f: PreviewableFile, size: number) => directThumbUrl(f, size);
const mediumSrcOf = (f: PreviewableFile) => thumbSrcOf(f, 1200) || streamUrlOf(f);
const originalSrcOf = (f: PreviewableFile) =>
  needsThumbPreview(f.mimeType, f.name) ? thumbSrcOf(f, 2048) : (streamUrlOf(f) || thumbSrcOf(f, 2048));


const fmtTime = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60), s2 = Math.floor(sec % 60);
  return `${m}:${String(s2).padStart(2, '0')}`;
};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function AudioPlayer({ file, src, hasPrev, hasNext, onPrev, onNext }: {
  file: PreviewableFile; src: string; hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: (shuffle?: boolean) => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { setTime(0); setDuration(0); setError(false); }, [file.id]);
  useEffect(() => { if (ref.current) ref.current.playbackRate = speed; }, [speed, file.id]);
  const toggle = () => { const a = ref.current; if (!a) return; if (a.paused) void a.play().catch(() => setError(true)); else a.pause(); };
  return (
    <div className="w-[92vw] max-w-md rounded-[2rem] bg-white/10 backdrop-blur-xl border border-white/15 shadow-2xl px-6 py-7 text-white"
      onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <audio ref={ref} key={file.id} src={src} autoPlay preload="auto"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={e => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        onError={() => setError(true)}
        onEnded={() => { if (repeat && ref.current) { ref.current.currentTime = 0; void ref.current.play(); } else if (hasNext) onNext(shuffle); }} />
      <div className={`mx-auto w-28 h-28 rounded-[2rem] bg-gradient-to-br from-amber-400 via-rose-500 to-violet-600 flex items-center justify-center shadow-xl ${playing ? 'animate-pulse' : ''}`}>
        <Music className="w-14 h-14" />
      </div>
      <p className="mt-5 font-bold text-center truncate">{file.name}</p>
      <p className="text-white/60 text-xs text-center mt-1">{error ? 'Could not play this audio. Try Download or Open in Drive.' : playing ? 'Now playing' : 'Paused'}</p>
      <input type="range" aria-label="Seek" min={0} max={duration || 0} step={0.1} value={Math.min(time, duration || 0)}
        disabled={!duration}
        onChange={e => { const v = Number(e.target.value); setTime(v); if (ref.current) ref.current.currentTime = v; }}
        className="w-full mt-6 accent-violet-400 h-2 cursor-pointer disabled:opacity-40" />
      <div className="flex justify-between text-xs text-white/70 font-mono"><span>{fmtTime(time)}</span><span>-{fmtTime(Math.max(0, duration - time))} · {fmtTime(duration)}</span></div>
      <div className="mt-4 flex items-center justify-center gap-3">
        <button type="button" aria-label="Shuffle" aria-pressed={shuffle} onClick={() => setShuffle(v => !v)}
          className={`tap44 w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition ${shuffle ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/80'}`}><Shuffle className="w-4.5 h-4.5" /></button>
        <button type="button" aria-label="Previous track" disabled={!hasPrev} onClick={onPrev}
          className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center active:scale-95 transition disabled:opacity-30"><SkipBack className="w-6 h-6" /></button>
        <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}
          className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-xl active:scale-95 transition">
          {playing ? <Pause className="w-8 h-8" /> : <Play className="w-8 h-8 ml-1" />}
        </button>
        <button type="button" aria-label="Next track" disabled={!hasNext} onClick={() => onNext(shuffle)}
          className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center active:scale-95 transition disabled:opacity-30"><SkipForward className="w-6 h-6" /></button>
        <button type="button" aria-label="Repeat" aria-pressed={repeat} onClick={() => setRepeat(v => !v)}
          className={`tap44 w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition ${repeat ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/80'}`}><Repeat className="w-4.5 h-4.5" /></button>
      </div>
      <div className="mt-4 flex items-center justify-center gap-1.5" aria-label="Playback speed">
        {SPEEDS.map(v => (
          <button key={v} type="button" onClick={() => setSpeed(v)} aria-pressed={speed === v}
            className={`tap44 px-3 py-2 rounded-full text-xs font-bold active:scale-95 transition ${speed === v ? 'bg-white text-black' : 'bg-white/10 text-white/80'}`}>{v}×</button>
        ))}
      </div>
      <p className="text-white/50 text-xs text-center mt-3">Next/previous jumps between audio files in this list.</p>
    </div>
  );
}

function TextDocViewer({ file, src }: { file: PreviewableFile; src: string }) {
  const [text, setText] = useState('');
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  useEffect(() => {
    let live = true; setState('loading'); setText('');
    fetch(src, { credentials: 'include' })
      .then(async r => { if (!r.ok) throw new Error(); const t = await r.text(); if (live) { setText(t.slice(0, 500000)); setState('ok'); } })
      .catch(() => { if (live) setState('error'); });
    return () => { live = false; };
  }, [src]);
  return (
    <div className="w-[94vw] max-w-3xl h-[76vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col text-left"
      onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <div className="flex items-center gap-2 px-4 py-3 border-b bg-slate-50 text-slate-800"><FileText className="w-5 h-5 text-violet-600" /><span className="font-semibold truncate text-sm">{file.name}</span></div>
      {state === 'loading' && <p className="p-6 text-slate-500 text-sm">Loading document…</p>}
      {state === 'error' && <p className="p-6 text-red-600 text-sm">Could not load this document. Use Download or Open in Drive below.</p>}
      {state === 'ok' && <pre className="flex-1 overflow-auto p-4 sm:p-6 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800 font-mono">{text || '(empty file)'}</pre>}
    </div>
  );
}

// Android Chrome has no built-in PDF viewer for iframes (blank page), so PDFs
// are rendered here with PDF.js, lazy-loaded only when a PDF is opened.
function PdfViewer({ file, src }: { file: PreviewableFile; src: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [pages, setPages] = useState(0);
  useEffect(() => {
    let live = true;
    let doc: any = null;
    (async () => {
      try {
        const pdfjs: any = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        doc = await pdfjs.getDocument({ url: src, withCredentials: true }).promise;
        if (!live) return;
        setPages(doc.numPages);
        const box = boxRef.current;
        if (!box) return;
        box.innerHTML = '';
        const width = Math.min(box.clientWidth - 16, 860);
        const maxPages = Math.min(doc.numPages, 60);
        for (let n = 1; n <= maxPages; n++) {
          if (!live) return;
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(2.5, (width / base.width) * Math.min(window.devicePixelRatio || 1, 2));
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / Math.min(window.devicePixelRatio || 1, 2))}px`;
          canvas.style.maxWidth = '100%';
          canvas.className = 'mx-auto mb-3 rounded-lg bg-white shadow';
          box.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          if (live && n === 1) setState('ok');
        }
        if (live) setState('ok');
      } catch {
        if (live) setState('error');
      }
    })();
    return () => { live = false; try { doc?.destroy(); } catch { /* noop */ } };
  }, [src]);
  return (
    <div className="w-[94vw] max-w-3xl h-[76vh] rounded-2xl bg-slate-800/80 shadow-2xl overflow-hidden flex flex-col"
      onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <div className="flex items-center gap-2 px-4 py-3 bg-slate-900/80 text-white">
        <FileText className="w-5 h-5 text-rose-400 shrink-0" />
        <span className="font-semibold truncate text-sm flex-1">{file.name}</span>
        {pages > 0 && <span className="text-xs text-white/60 shrink-0">{pages} {pages === 1 ? 'page' : 'pages'}</span>}
      </div>
      {state === 'loading' && <p className="p-6 text-white/70 text-sm">Loading PDF…</p>}
      {state === 'error' && <p className="p-6 text-red-300 text-sm">Could not load this PDF. Use Download or Open in Drive below.</p>}
      <div ref={boxRef} className="flex-1 overflow-y-auto overflow-x-hidden p-2" />
    </div>
  );
}

export function FilePreviewModal({ file, files, onClose }: Props) {
  const [removed, setRemoved] = useState<Record<string,boolean>>({});
  const rawList = files && files.length ? files : (file ? [file] : []);
  const list = rawList.filter(f => !removed[`${f.driveId}-${f.id}`]);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [hd, setHd] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [aiIndex, setAiIndex] = useState<Record<string,{caption:string;tags:string[]}>>({});
  const [overrides, setOverrides] = useState<Record<string,{name?:string;starred?:boolean}>>({});
  const [busy, setBusy] = useState('');
  const [videoMode, setVideoMode] = useState<Record<string, 'original' | 'compat' | 'drive'>>({});
  const [videoStalled, setVideoStalled] = useState<Record<string, boolean>>({});
  const videoProgressRef = useRef<Record<string, { time: number; at: number }>>({});
  const drives = useDriveStore(st => st.drives);
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  // Close through the history entry we pushed, so Escape / X / Back all
  // leave the history stack exactly as they found it (no stale entry that
  // swallows the user's next Back press).
  const closeViaHistory = useCallback(() => {
    if (pushedRef.current && (window.history.state as any)?.mchPreview) window.history.back();
    else onCloseRef.current();
  }, []);
  const touchRef = useRef<{ x: number; y: number; dist: number } | null>(null);
  const lastTapRef = useRef(0);
  // Finger-follow swipe + zoom pan (Apple Photos feel): the photo tracks
  // the finger 1:1, rubber-bands at the first/last item, and a flick's
  // momentum carries to the next item.
  const [dragX, setDragX] = useState(0);
  const [dragAnim, setDragAnim] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoomAnim, setZoomAnim] = useState(false);
  const gestureRef = useRef<any>(null);
  const movedAtRef = useRef(0);
  const clampPan = useCallback((pt: { x: number; y: number }, z: number) => {
    const maxX = (window.innerWidth * (z - 1)) / 2 + 40;
    const maxY = (window.innerHeight * (z - 1)) / 2 + 40;
    return { x: Math.min(maxX, Math.max(-maxX, pt.x)), y: Math.min(maxY, Math.max(-maxY, pt.y)) };
  }, []);

  useEffect(() => {
    if (!file) return;
    const i = list.findIndex(f => f.id === file.id && f.driveId === file.driveId);
    setIndex(i >= 0 ? i : 0); setZoom(1); setPan({ x: 0, y: 0 }); setDragX(0);
    // Fresh viewer state for every open/file: a previously deleted,
    // failed-to-load, HD or renamed file must not leak into this session.
    setRemoved({}); setFailed({}); setHd({}); setLoaded({});
    setOverrides({}); setBusy(''); setVideoMode({}); setVideoStalled({}); videoProgressRef.current = {};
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
    setZoom(1); setPan({ x: 0, y: 0 }); setDragX(0); setDragAnim(false);
    setIndex(i => Math.min(list.length - 1, Math.max(0, i + dir)));
  }, [list.length]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') closeViaHistory();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, go, closeViaHistory]);

  // AI description for viewer caption (from search result or AI index).
  useEffect(() => {
    if (!file || Object.keys(aiIndex).length) return;
    fetch('/api/drives/ai/index', { credentials: 'include' }).then(r => r.ok ? r.json() : null).then(d => {
      if (!d?.items) return;
      const map: Record<string,{caption:string;tags:string[]}> = {};
      d.items.forEach((x:any)=>{ map[`${x.driveId}-${x.fileId}`] = { caption: x.caption||'', tags: x.tags||[] }; });
      setAiIndex(map);
    }).catch(()=>{});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!file]);

  // Preload neighbours so swipe feels instant.
  useEffect(() => {
    [index - 2, index - 1, index + 1, index + 2].forEach(i => {
      const f = list[i];
      if (f?.mimeType?.includes('image')) { const img = new Image(); img.src = mediumSrcOf(f) || ''; }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, list.length]);

  if (!file || !list.length) return null;
  const baseCurrent = list[Math.min(index, list.length - 1)] || file;
  const ov = overrides[`${baseCurrent.driveId}-${baseCurrent.id}`] || {};
  const current = { ...baseCurrent, name: ov.name || baseCurrent.name, starred: ov.starred ?? baseCurrent.starred };
  const isImage = current.mimeType?.includes('image');
  const isVideo = current.mimeType?.includes('video');
  const mime = (current.mimeType || '').toLowerCase();
  const ext = (current.name.split('.').pop() || '').toLowerCase();
  const isAudio = mime.includes('audio') || ['mp3','m4a','aac','wav','ogg','opus','flac','amr'].includes(ext);
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isTextDoc = mime.startsWith('text/') || ['application/json','application/xml','application/javascript'].includes(mime) || ['txt','md','csv','log','json','xml','html','htm'].includes(ext);
  const isOfficeDoc = /officedocument|msword|ms-excel|ms-powerpoint|opendocument|google-apps\.(document|spreadsheet|presentation)/.test(mime)
    || ['doc','docx','xls','xlsx','ppt','pptx','odt','ods','odp','rtf'].includes(ext);
  const audioIndexes = list.map((f, i) => (f.mimeType?.includes('audio') || ['mp3','m4a','aac','wav','ogg','opus','flac','amr'].includes((f.name.split('.').pop() || '').toLowerCase())) ? i : -1).filter(i => i >= 0);
  const prevAudio = [...audioIndexes].reverse().find(i => i < index);
  const nextAudio = audioIndexes.find(i => i > index);
  const mode = videoMode[current.id] || 'original';
  const driveEmail = drives.find(d => d.id === current.driveId)?.email;
  const drivePreviewUrl = `https://drive.google.com/file/d/${current.id}/preview${driveEmail ? `?authuser=${encodeURIComponent(driveEmail)}` : ''}`;
  const advanceVideoMode = () => setVideoMode(m => ({ ...m, [current.id]: (m[current.id] || 'original') === 'original' ? 'compat' : 'drive' }));
  const handleClose = closeViaHistory;
  const wantOriginal = !!hd[current.id] || zoom > 1.6;
  const imgSrc = failed[current.id] ? thumbSrcOf(current, 800)
    : wantOriginal ? originalSrcOf(current) : mediumSrcOf(current);
  const blurSrc = thumbSrcOf(current, 400);

  const onTouchStart = (e: ReactTouchEvent) => {
    setDragAnim(false); setZoomAnim(false);
    if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      gestureRef.current = {
        mode: 'pinch', dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        zoom, pan: { ...pan },
        mid: { x: (a.clientX + b.clientX) / 2 - window.innerWidth / 2, y: (a.clientY + b.clientY) / 2 - window.innerHeight / 2 },
      };
      touchRef.current = null;
      return;
    }
    const t0 = e.touches[0];
    // Do not hijack the video seek bar (bottom strip of the video).
    const vid = (e.target as HTMLElement).closest?.('video') as HTMLVideoElement | null;
    if (vid && t0.clientY > vid.getBoundingClientRect().bottom - 64) { gestureRef.current = null; return; }
    gestureRef.current = {
      mode: zoom > 1.05 ? 'pan' : 'swipe',
      x: t0.clientX, y: t0.clientY, lastX: t0.clientX, lastT: performance.now(), vel: 0,
      pan: { ...pan }, moved: false,
    };
    touchRef.current = { x: t0.clientX, y: t0.clientY, dist: 0 };
  };
  const onTouchMove = (e: ReactTouchEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    if (g.mode === 'pinch' && e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const z = Math.min(4, Math.max(1, g.zoom * (dist / Math.max(1, g.dist))));
      // Keep the content under the pinch midpoint fixed while zooming.
      const ratio = z / g.zoom;
      setZoom(z);
      setPan(z <= 1.01 ? { x: 0, y: 0 } : clampPan({
        x: g.mid.x - (g.mid.x - g.pan.x) * ratio,
        y: g.mid.y - (g.mid.y - g.pan.y) * ratio,
      }, z));
      movedAtRef.current = Date.now();
      return;
    }
    if (e.touches.length !== 1) return;
    const t0 = e.touches[0];
    const dx = t0.clientX - g.x, dy = t0.clientY - g.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { g.moved = true; movedAtRef.current = Date.now(); }
    if (g.mode === 'pan') {
      setPan(clampPan({ x: g.pan.x + dx, y: g.pan.y + dy }, zoom));
      return;
    }
    if (Math.abs(dx) < Math.abs(dy) * 0.8) return; // vertical intent: not a swipe
    const now = performance.now();
    if (now > g.lastT) g.vel = (t0.clientX - g.lastX) / (now - g.lastT); // px per ms
    g.lastX = t0.clientX; g.lastT = now;
    const atEdge = (index <= 0 && dx > 0) || (index >= list.length - 1 && dx < 0);
    setDragX(atEdge ? dx * 0.35 : dx); // rubber-band resistance at the ends
  };
  const onTouchEnd = (e: ReactTouchEvent) => {
    const g = gestureRef.current; gestureRef.current = null; touchRef.current = null;
    if (!g) return;
    if (g.mode === 'pinch') {
      if (zoom < 1.08) { setZoomAnim(true); setZoom(1); setPan({ x: 0, y: 0 }); }
      return;
    }
    if (g.mode === 'pan') return;
    const dx = dragX;
    const flick = Math.abs(g.vel) > 0.45 && Math.abs(dx) > 24;
    const dir = dx < 0 ? 1 : -1;
    const canGo = dir > 0 ? index < list.length - 1 : index > 0;
    setDragAnim(true);
    if (canGo && (Math.abs(dx) > 64 || flick)) {
      // Momentum: slide the current item out, then switch.
      setDragX(dir > 0 ? -window.innerWidth : window.innerWidth);
      window.setTimeout(() => go(dir), 210);
    } else {
      setDragX(0); // spring back
    }
  };
  const onTap = (e: ReactMouseEvent) => {
    if (Date.now() - movedAtRef.current < 250) return; // was a drag, not a tap
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoomAnim(true);
      if (zoom > 1.05) { setZoom(1); setPan({ x: 0, y: 0 }); }
      else {
        // Zoom into the exact point tapped, like Apple Photos.
        const z = 2.5;
        const cx = e.clientX - window.innerWidth / 2, cy = e.clientY - window.innerHeight / 2;
        setZoom(z);
        setPan(clampPan({ x: cx * (1 - z), y: cy * (1 - z) }, z));
      }
      lastTapRef.current = 0;
    } else lastTapRef.current = now;
  };

  const keyOf = (f: PreviewableFile) => `${f.driveId}-${f.id}`;
  const doShare = async () => {
    if (!current.driveId || busy) return; setBusy('share');
    try {
      const r = await fetch(`/api/drives/${current.driveId}/files/${current.id}/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ days: 7, name: current.name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.error || 'Share failed');
      if (navigator.share) { try { await navigator.share({ title: current.name, url: d.url }); } catch { /* user cancelled */ } }
      else { await navigator.clipboard.writeText(d.url).catch(() => {}); toast('Share link copied — preview opens first.', 'success'); }
    } catch (e: any) { toast(e?.message || 'Could not create share link.', 'error'); }
    finally { setBusy(''); }
  };
  const doDelete = async () => {
    if (!current.driveId || busy) return;
    if (!(await confirmDialog(`Move "${current.name}" to trash?`, 'You can restore it from Trash within 30 days. After 30 days Google deletes it permanently.', 'Move to trash'))) return;
    setBusy('delete');
    try {
      const r = await fetch(`/api/drives/${current.driveId}/files/${current.id}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) throw new Error('Delete failed');
      haptic([12, 40, 12]); toast('Moved to trash. Restore it from Trash within 30 days.', 'success');
      const wasLast = list.length <= 1;
      setRemoved(m => ({ ...m, [keyOf(current)]: true }));
      setIndex(i => Math.max(0, Math.min(i, list.length - 2)));
      if (wasLast) handleClose();
    } catch { toast('Could not delete. Please try again.', 'error'); }
    finally { setBusy(''); }
  };
  const doVault = async () => {
    if (!current.driveId || busy) return; setBusy('vault');
    const r = await addToVault(current, current.driveId);
    setBusy('');
    if (r.ok) {
      toast('Moved to Private Vault. It is now hidden everywhere else.', 'success');
      const wasLast = list.length <= 1;
      setRemoved(m => ({ ...m, [keyOf(current)]: true }));
      setIndex(i => Math.max(0, Math.min(i, list.length - 2)));
      if (wasLast) handleClose();
    } else if (r.code === 'VAULT_NO_PASSWORD') toast('Set a vault password first — open Private Vault from the menu.', 'error');
    else toast(r.error || 'Could not move to vault.', 'error');
  };
  const doRename = async () => {
    if (!current.driveId || busy) return;
    const name = await promptDialog('Rename file', current.name);
    if (!name?.trim() || name.trim() === current.name) return;
    setBusy('rename');
    try {
      const r = await fetch(`/api/drives/${current.driveId}/files/${current.id}/rename`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim() }), credentials: 'include' });
      if (!r.ok) throw new Error('Rename failed');
      setOverrides(m => ({ ...m, [keyOf(current)]: { ...m[keyOf(current)], name: name.trim() } }));
      toast('Renamed.', 'success');
    } catch { toast('Rename failed. Please try again.', 'error'); }
    finally { setBusy(''); }
  };
  const doStar = async () => {
    if (!current.driveId || busy) return; setBusy('star');
    const next = !current.starred;
    try {
      const r = await fetch(`/api/drives/${current.driveId}/files/${current.id}/star`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ starred: next }), credentials: 'include' });
      if (!r.ok) throw new Error('Star failed');
      setOverrides(m => ({ ...m, [keyOf(current)]: { ...m[keyOf(current)], starred: next } }));
      toast(next ? 'Starred.' : 'Star removed.', 'success');
    } catch { toast('Could not update star.', 'error'); }
    finally { setBusy(''); }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] bg-black/95 select-none touch-none" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between gap-2 p-3 bg-gradient-to-b from-black/70 to-transparent">
          <Button variant="ghost" className="text-white hover:bg-white/20 gap-1.5 h-10 pl-2.5 pr-3.5 rounded-full bg-white/10" onClick={handleClose} aria-label="Back">
            <ArrowLeft className="w-5 h-5" /> Back
          </Button>
          <span className="text-white/90 text-sm font-semibold">{index + 1} / {list.length}</span>
          <div className="flex items-center gap-1">
            {isImage && current.driveId && !needsThumbPreview(current.mimeType, current.name) && (
              <Button variant="ghost" className={`gap-1 h-10 px-3 rounded-full ${hd[current.id] ? 'bg-white text-black' : 'text-white bg-white/10 hover:bg-white/20'}`} aria-label="HD original"
                onClick={() => setHd(h => ({ ...h, [current.id]: !h[current.id] }))}>
                <ImageIcon className="w-4 h-4" /> HD
              </Button>
            )}
            {current.driveId && (
              <Button variant="ghost" size="icon" className="text-white hover:bg-white/20 w-10 h-10 rounded-full" aria-label="Download"
                onClick={() => void downloadWithNotification(`/api/drives/${current.driveId}/files/${current.id}/download${current.vaultToken ? `?vt=${encodeURIComponent(current.vaultToken)}` : ''}`, current.name, Number(current.size) || undefined)}>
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

        <div className="absolute inset-0 overflow-hidden" onClick={onTap}>
          {/* Neighbour peek while swiping (images only) */}
          {dragX !== 0 && [index - 1, index + 1].map(i => {
            const nf = list[i];
            if (!nf || !nf.mimeType?.includes('image')) return null;
            const base = i < index ? -window.innerWidth : window.innerWidth;
            return (
              <div key={nf.id} aria-hidden className="absolute inset-0 flex items-center justify-center pointer-events-none"
                style={{ transform: `translateX(${base + dragX}px)`, transition: dragAnim ? 'transform .24s cubic-bezier(.2,.9,.25,1)' : 'none' }}>
                <img src={mediumSrcOf(nf)} alt="" draggable={false} referrerPolicy="no-referrer" className="max-w-full max-h-[86vh] object-contain opacity-90" />
              </div>
            );
          })}
          <div className="absolute inset-0 flex items-center justify-center"
            style={{ transform: `translateX(${dragX}px)`, transition: dragAnim ? 'transform .24s cubic-bezier(.2,.9,.25,1)' : 'none' }}>
          {isImage ? (
            <div key={current.id} className="relative flex items-center justify-center max-w-full max-h-[86vh]" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: zoomAnim ? 'transform .32s cubic-bezier(.2,.9,.25,1.05)' : 'none' }}>
              {blurSrc && !loaded[current.id + (wantOriginal ? ':hd' : ':med')] && (
                <img src={blurSrc} alt="" aria-hidden draggable={false} referrerPolicy="no-referrer"
                  className="max-w-full max-h-[86vh] object-contain blur-sm opacity-80" />
              )}
              <motion.img initial={{ opacity: 0 }} animate={{ opacity: loaded[current.id + (wantOriginal ? ':hd' : ':med')] ? 1 : 0 }} transition={{ duration: 0.25 }}
                src={imgSrc} alt={current.name} draggable={false} referrerPolicy="no-referrer" decoding="async"
                onLoad={() => setLoaded(l => ({ ...l, [current.id + (wantOriginal ? ':hd' : ':med')]: true }))}
                onError={() => setFailed(f => ({ ...f, [current.id]: true }))}
                className={`${blurSrc && !loaded[current.id + (wantOriginal ? ':hd' : ':med')] ? 'absolute inset-0 m-auto' : ''} max-w-full max-h-[86vh] object-contain shadow-2xl`} />
              {!loaded[current.id + (wantOriginal ? ':hd' : ':med')] && (
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 text-white/90 text-xs bg-black/50 rounded-full px-3 py-1 backdrop-blur">{wantOriginal ? 'Loading HD…' : 'Loading photo…'}</span>
              )}
            </div>
          ) : isVideo && streamUrlOf(current) ? (
            mode === 'drive' ? (
              <div key={current.id + ':drive'} className="flex flex-col items-center gap-3 max-w-full">
                <iframe src={drivePreviewUrl} title={current.name}
                  allow="autoplay; fullscreen" allowFullScreen className="w-[94vw] h-[68vh] rounded-2xl bg-black shadow-2xl border-0" />
                <div className="flex flex-wrap justify-center gap-2 px-4">
                  <button type="button" onClick={() => setVideoMode(m => ({ ...m, [current.id]: 'compat' }))}
                    className="rounded-full px-4 py-2 text-sm font-bold text-white bg-white/15 hover:bg-white/25 active:scale-95 transition">Back to compatible player</button>
                  {current.webViewLink && <button type="button" onClick={() => window.open(current.webViewLink, '_blank')}
                    className="rounded-full px-4 py-2 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-violet-600 active:scale-95 transition">Open in Google Drive</button>}
                </div>
                <p className="text-white/60 text-xs px-6 text-center">If Drive says “Unable to load”, this Google account may not be signed in in this browser — use Open in Google Drive or Download.</p>
              </div>
            ) : (
            <div key={current.id + ':' + mode} className="relative flex flex-col items-center gap-3 max-w-full">
              <video src={streamUrlOf(current, mode === 'compat')} poster={driveThumbUrl(current.driveId, current.id, 800, current.vaultToken)}
                controls autoPlay playsInline preload="auto" className="max-w-full max-h-[68vh] shadow-2xl bg-black"
                onError={advanceVideoMode}
                onLoadedMetadata={e => { if ((e.target as HTMLVideoElement).videoWidth === 0) advanceVideoMode(); }}
                onTimeUpdate={e => { videoProgressRef.current[current.id] = { time: (e.target as HTMLVideoElement).currentTime, at: Date.now() }; setVideoStalled(m => m[current.id] ? { ...m, [current.id]: false } : m); }}
                onPlaying={() => setVideoStalled(m => ({ ...m, [current.id]: false }))}
                onWaiting={e => {
                  const el = e.target as HTMLVideoElement;
                  const seen = videoProgressRef.current[current.id];
                  window.setTimeout(() => {
                    const now = videoProgressRef.current[current.id];
                    if (!el.paused && el.readyState < 3 && (!now || now.time === seen?.time)) setVideoStalled(m => ({ ...m, [current.id]: true }));
                  }, 8000);
                }} />
              <button type="button" onClick={advanceVideoMode}
                className={`rounded-full px-4 py-2 text-sm font-bold text-white active:scale-95 transition ${videoStalled[current.id] ? 'bg-gradient-to-r from-blue-600 to-violet-600 shadow-lg' : 'bg-white/15 hover:bg-white/25'}`}>
                {mode === 'original'
                  ? (videoStalled[current.id] ? 'Video stuck? Try compatible player' : 'Not playing? Try compatible player')
                  : 'Still not playing? Try Drive player'}
              </button>
              <p className="text-white/60 text-xs px-6 text-center">{mode === 'compat' ? 'Compatible player uses Google’s converted copy when available.' : 'Phone videos (HEVC) may need the compatible player.'}</p>
            </div>
            )
          ) : isAudio && streamUrlOf(current) ? (
            <AudioPlayer file={current} src={streamUrlOf(current)!}
              hasPrev={prevAudio !== undefined} hasNext={nextAudio !== undefined}
              onPrev={() => prevAudio !== undefined && setIndex(prevAudio)}
              onNext={(shuffle) => { if (shuffle && audioIndexes.length > 1) { const pool = audioIndexes.filter(i => i !== index); setIndex(pool[Math.floor(Math.random() * pool.length)]); } else if (nextAudio !== undefined) setIndex(nextAudio); }} />
          ) : isPdf && streamUrlOf(current) ? (
            <PdfViewer file={current} src={streamUrlOf(current)!} />
          ) : isTextDoc && streamUrlOf(current) ? (
            <TextDocViewer file={current} src={streamUrlOf(current)!} />
          ) : isOfficeDoc ? (
            <div key={current.id} className="flex flex-col items-center gap-3" onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
              <iframe src={drivePreviewUrl} title={current.name} allow="fullscreen" allowFullScreen className="w-[94vw] max-w-3xl h-[72vh] rounded-2xl bg-white shadow-2xl border-0" />
              <div className="flex flex-wrap justify-center gap-2 px-4">
                {current.webViewLink && <button type="button" onClick={() => window.open(current.webViewLink, '_blank')}
                  className="rounded-full px-4 py-2 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-violet-600 active:scale-95 transition">Open in Google Drive</button>}
              </div>
              <p className="text-white/60 text-xs px-6 text-center">Word/Excel/PowerPoint preview uses Google Drive. If it stays blank, that Google account may not be signed in here — use Open in Google Drive or Download.</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 text-white/80 px-6 text-center">
              <FileIcon className="w-16 h-16" /><p>Preview isn't available for this file type.</p>
              {current.webViewLink && <Button variant="secondary" className="gap-2" onClick={() => window.open(current.webViewLink, '_blank')}><ExternalLink className="w-4 h-4" /> Open in Drive instead</Button>}
            </div>
          )}
          </div>
        </div>

        {index > 0 && (
          <button aria-label="Previous" onClick={() => go(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 z-20 tap44 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur"><ChevronLeft className="w-6 h-6" /></button>
        )}
        {index < list.length - 1 && (
          <button aria-label="Next" onClick={() => go(1)} className="absolute right-2 top-1/2 -translate-y-1/2 z-20 tap44 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur"><ChevronRight className="w-6 h-6" /></button>
        )}

        <div className="absolute bottom-0 left-0 right-0 z-20 text-center text-white bg-gradient-to-t from-black/80 via-black/50 to-transparent px-4 pt-10 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className="font-medium truncate">{current.name}</p>
          <p className="text-sm opacity-75 mt-0.5">{formatSize(current.size)}{current.modifiedTime ? ` · ${formatDate(current.modifiedTime)}` : ''}</p>
          {(() => { const ai = current.aiCaption ? { caption: current.aiCaption, tags: current.aiTags || [] } : aiIndex[`${current.driveId}-${current.id}`];
            return ai?.caption ? <p className="text-sm text-violet-200 mt-1.5 max-w-xl mx-auto line-clamp-2">✨ {ai.caption}{ai.tags?.length ? <span className="block text-xs opacity-75 mt-0.5">{ai.tags.slice(0,6).join(' · ')}</span> : null}</p> : null; })()}
          {current.driveId && (
            <div className="mt-3 flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
              {[
                { label: busy === 'share' ? 'Sharing…' : 'Share', icon: <Share2 className="w-5 h-5" />, fn: doShare, cls: '' },
                { label: current.starred ? 'Starred' : 'Star', icon: <Star className={`w-5 h-5 ${current.starred ? 'fill-amber-400 text-amber-400' : ''}`} />, fn: doStar, cls: '' },
                { label: 'Rename', icon: <Edit2 className="w-5 h-5" />, fn: doRename, cls: '' },
                ...(current.webViewLink ? [{ label: 'Drive', icon: <ExternalLink className="w-5 h-5" />, fn: () => window.open(current.webViewLink, '_blank'), cls: '' }] : []),
                ...(current.inVault ? [] : [{ label: busy === 'vault' ? 'Locking…' : 'Vault', icon: <Lock className="w-5 h-5" />, fn: doVault, cls: '' }]),
                { label: busy === 'delete' ? 'Deleting…' : 'Delete', icon: <Trash2 className="w-5 h-5" />, fn: doDelete, cls: 'text-red-300' },
              ].map(a => (
                <button key={a.label} type="button" aria-label={a.label} disabled={!!busy} onClick={a.fn}
                  className={`flex flex-col items-center gap-1 min-w-[60px] px-2 py-2 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 transition disabled:opacity-50 ${a.cls}`}>
                  {a.icon}<span className="text-xs font-semibold">{a.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </AnimatePresence>
  );
}
