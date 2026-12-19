import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { X, RotateCw, ZoomIn, Check } from 'lucide-react';
import { Button } from '../ui/Button';

const VIEW = 280; // crop circle diameter (px in modal)

export function AvatarCropModal({ file, onCancel, onSave }: {
  file: File;
  onCancel: () => void;
  onSave: (dataUrl: string) => Promise<void> | void;
}) {
  const [url, setUrl] = useState('');
  const [nat, setNat] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1); // multiplier over cover-fit
  const [rot, setRot] = useState(0); // degrees, multiples of 90
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    const img = new Image();
    img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const rotated = rot % 180 !== 0;
  const effW = rotated ? nat.h : nat.w;
  const effH = rotated ? nat.w : nat.h;
  const baseScale = effW && effH ? Math.max(VIEW / effW, VIEW / effH) : 1;
  const scale = baseScale * zoom;

  function clampPan(p: { x: number; y: number }, z = zoom) {
    const s = baseScale * z;
    const maxX = Math.max(0, (effW * s - VIEW) / 2);
    const maxY = Math.max(0, (effH * s - VIEW) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, p.x)), y: Math.min(maxY, Math.max(-maxY, p.y)) };
  }

  function onPointerDown(e: ReactPointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  }
  function onPointerMove(e: ReactPointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const z = Math.min(4, Math.max(1, pinch.current.zoom * (dist / pinch.current.dist)));
      setZoom(z);
      setPan((p) => clampPan(p, z));
    } else if (pointers.current.size === 1) {
      setPan((p) => clampPan({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
    }
  }
  function onPointerUp(e: ReactPointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  async function save() {
    if (!nat.w) return;
    setBusy(true);
    try {
      const OUT = 512;
      const canvas = document.createElement('canvas');
      canvas.width = OUT; canvas.height = OUT;
      const ctx = canvas.getContext('2d')!;
      const img = new Image();
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error()); img.src = url; });
      const k = OUT / VIEW;
      ctx.translate(OUT / 2 + pan.x * k, OUT / 2 + pan.y * k);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(scale * k, scale * k);
      ctx.drawImage(img, -nat.w / 2, -nat.h / 2);
      await onSave(canvas.toDataURL('image/jpeg', 0.88));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4" role="dialog" aria-label="Crop profile photo">
      <div className="glass w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-1">
          <h2 className="font-bold text-foreground text-lg">Photo crop karein</h2>
          <button aria-label="Cancel" onClick={onCancel} className="p-2 rounded-full hover:bg-muted text-muted-foreground"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-muted-foreground mb-4">Photo ko drag karke set karein, pinch ya slider se zoom karein.</p>

        <div className="mx-auto relative overflow-hidden rounded-full ring-4 ring-primary/30 bg-muted touch-none select-none cursor-grab active:cursor-grabbing"
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          {url && nat.w > 0 && (
            <img src={url} alt="" draggable={false}
              className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
              style={{
                width: nat.w * scale, height: nat.h * scale,
                transform: `translate(-50%,-50%) translate(${pan.x}px,${pan.y}px) rotate(${rot}deg)`,
              }} />
          )}
        </div>

        <div className="flex items-center gap-3 mt-5">
          <ZoomIn className="w-4 h-4 text-muted-foreground shrink-0" />
          <input aria-label="Zoom" type="range" min={1} max={4} step={0.01} value={zoom} className="w-full accent-violet-600"
            onChange={(e) => { const z = Number(e.target.value); setZoom(z); setPan((p) => clampPan(p, z)); }} />
          <button aria-label="Rotate" onClick={() => { setRot((r) => (r + 90) % 360); setPan({ x: 0, y: 0 }); }}
            className="p-2.5 rounded-full bg-muted hover:bg-muted/70 text-foreground shrink-0"><RotateCw className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-5">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={save} isLoading={busy} className="gap-2"><Check className="w-4 h-4" /> Save photo</Button>
        </div>
      </div>
    </div>
  );
}
