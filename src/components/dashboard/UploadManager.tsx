import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useDragControls } from 'motion/react';
import { useUploadStore, getSavedSessions, dropSavedSession, clearSavedSessions } from '../../store/uploadStore';
import { toast } from '../../store/toastStore';
import { Pause, Play, X, Check, AlertCircle, RotateCcw } from 'lucide-react';
import { formatSize, countLabel } from '../../lib/fileUtils';
import { haptic } from '../../lib/haptics';

const fmtTime = (s?: number) => {
  if (!s || !isFinite(s) || s < 0) return 'calculating…';
  if (s < 60) return `${Math.ceil(s)}s left`;
  return `${Math.floor(s / 60)}m ${Math.ceil(s % 60)}s left`;
};

export function UploadManager() {
  const { tasks, batchSpeed, batchEta, pauseTask, resumeTask, cancelTask, clearCompleted, addTasks } = useUploadStore();
  const [saved, setSaved] = useState(() => getSavedSessions());
  const fileRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [hidden, setHidden] = useState(false);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelDrag = useDragControls();
  const ringDragged = useRef(false);

  const active = tasks.filter(t => ['pending', 'uploading', 'paused'].includes(t.status));
  const errors = tasks.filter(t => t.status === 'error');
  const completed = tasks.filter(t => t.status === 'completed');
  const visible = tasks.filter(t => t.status !== 'canceled');
  const allDone = visible.length > 0 && active.length === 0 && errors.length === 0;

  // Brief tick at 100%, then auto-hide + clear completed.
  useEffect(() => {
    if (allDone) {
      haptic([14, 50, 14]);
      setHidden(false);
      doneTimer.current = setTimeout(() => { setHidden(true); setExpanded(false); clearCompleted(); }, 2200);
    } else if (active.length > 0 || errors.length > 0) {
      setHidden(false);
      if (doneTimer.current) clearTimeout(doneTimer.current);
    }
    return () => { if (doneTimer.current) clearTimeout(doneTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone, active.length, errors.length]);

  if ((!visible.length || hidden) && saved.length) return (
    <div className="fixed right-4 bottom-28 md:bottom-24 z-[60] glass-strong rounded-3xl p-3.5 w-[19rem] max-w-[calc(100vw-2rem)] shadow-2xl" role="alert">
      <p className="text-sm font-extrabold">{saved.length} upload{saved.length === 1 ? '' : 's'} left incomplete</p>
      <p className="text-xs text-muted-foreground mt-1">Tap Resume and select the same file — it continues from where it stopped, not from the start. This stays here until you resume or dismiss it.</p>
      <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
        {saved.map(x => (
          <div key={`${x.name}-${x.size}`} className="flex items-center gap-2 rounded-2xl bg-white/45 dark:bg-white/5 px-2.5 py-2">
            <span className="flex-1 min-w-0"><span className="block text-xs font-bold truncate" title={x.name}>{x.name}</span><span className="block text-xs text-muted-foreground">{formatSize(x.size)}</span></span>
            <button className="tap44 shrink-0 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-bold px-3.5 py-2 active:scale-95" onClick={() => fileRef.current?.click()}>Resume</button>
            <button aria-label={`Dismiss ${x.name}`} className="tap44 shrink-0 w-7 h-7 rounded-full bg-white/60 dark:bg-white/10 flex items-center justify-center" onClick={() => { dropSavedSession(x.name, x.size); setSaved(getSavedSessions()); }}><X className="w-3 h-3" /></button>
          </div>
        ))}
      </div>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={e => {
        const fs = [...(e.target.files || [])]; e.target.value = '';
        if (!fs.length) return; // picker cancelled: keep the prompt
        let matched = 0;
        fs.forEach(f => { const sv = saved.find(x => x.name === f.name && x.size === f.size); if (sv) { matched++; addTasks([f], sv.driveId, sv.folderId); } });
        if (!matched) { toast('That file does not match an incomplete upload. Select the same file to resume.', 'error'); return; }
        toast('Resuming upload from where it stopped.', 'success');
        setSaved(getSavedSessions());
      }} />
      <button className="mt-2.5 w-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-bold py-2 active:scale-[0.98]" onClick={() => fileRef.current?.click()}>Select file{saved.length === 1 ? '' : 's'} to resume</button>
      <button className="mt-1.5 w-full text-xs text-muted-foreground py-1" onClick={() => { clearSavedSessions(); setSaved([]); }}>Dismiss all</button>
    </div>
  );
  if (!visible.length || hidden) return null;

  const totalBytes = visible.reduce((a, t) => a + t.totalBytes, 0);
  const uploadedBytes = visible.reduce((a, t) => a + (t.status === 'completed' ? t.totalBytes : t.uploadedBytes), 0);
  const pct = totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)) : (allDone ? 100 : 0);
  // Same confirmed-bytes aggregate the notification shows — never a sum
  // of per-file buffered-progress samples (that read ~2x too high).
  const speed = batchSpeed;
  const eta = batchEta;
  const R = 26, CIRC = 2 * Math.PI * R;
  const current = active[0] || errors[0] || completed[completed.length - 1];

  return (
    <div className="fixed right-4 bottom-28 md:bottom-24 z-50 flex flex-col items-end gap-2">
      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 340, damping: 28 }}
            drag="y" dragListener={false} dragControls={panelDrag}
            dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.15, bottom: 0.6 }}
            onDragEnd={(_, info) => { if (info.offset.y > 60 || info.velocity.y > 450) setExpanded(false); }}
            className="glass-strong rounded-[1.6rem] w-[19rem] max-w-[calc(100vw-2rem)] p-3.5 max-h-[55vh] overflow-y-auto">
            <div aria-hidden className="mx-auto -mt-1 mb-2 h-1.5 w-10 rounded-full bg-foreground/20 touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => panelDrag.start(e)} />
            <div className="flex items-center justify-between mb-2 touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) panelDrag.start(e); }}>
              <p className="text-sm font-extrabold text-foreground">
                {errors.length ? 'Upload problem' : allDone ? 'Upload complete' : `Uploading ${completed.length}/${visible.length} ${visible.length === 1 ? 'file' : 'files'}${tasks.some(x => x.status === 'pending') ? ` · ${tasks.filter(x => x.status === 'pending').length} in queue` : ''}`}
              </p>
              <button aria-label="Close upload details" onClick={() => setExpanded(false)} className="tap44 w-8 h-8 rounded-full bg-white/50 dark:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>
            </div>
            {!allDone && active.length > 0 && (
              <p className="mb-2 rounded-2xl bg-blue-600/10 px-3 py-2 text-xs font-extrabold text-blue-700 dark:text-blue-300">
                {speed && speed > 0 ? `${formatSize(speed)}/s · ${fmtTime(eta)}` : 'Calculating speed…'} · {pct}% · {formatSize(uploadedBytes)} of {formatSize(totalBytes)}
              </p>
            )}
            <div className="space-y-2">
              {[...tasks.filter(t=>t.status==='uploading'),...tasks.filter(t=>t.status==='paused'),...errors].slice(0, 6).map(task => (
                <div key={task.id} className="rounded-2xl bg-white/45 dark:bg-white/5 border border-white/50 dark:border-white/10 p-2.5">
                  <div className="flex items-start gap-2">
                    <p className="flex-1 min-w-0 text-[13px] font-bold leading-snug break-all line-clamp-2" title={task.file.name}>{task.file.name}</p>
                    {task.status === 'uploading' && <button aria-label="Pause" onClick={() => pauseTask(task.id)} className="tap44 w-8 h-8 shrink-0 rounded-full bg-white/60 dark:bg-white/10 flex items-center justify-center"><Pause className="w-3.5 h-3.5" /></button>}
                    {(task.status === 'paused' || task.status === 'error') && <button aria-label={task.status === 'error' ? 'Retry' : 'Resume'} onClick={() => resumeTask(task.id)} className="tap44 w-8 h-8 shrink-0 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center">{task.status === 'error' ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}</button>}
                    {task.status === 'completed'
                      ? <span className="w-7 h-7 shrink-0 rounded-full bg-emerald-500 text-white flex items-center justify-center"><Check className="w-4 h-4" /></span>
                      : <button aria-label="Cancel upload" onClick={() => cancelTask(task.id)} className="tap44 w-8 h-8 shrink-0 rounded-full bg-white/60 dark:bg-white/10 text-destructive flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>}
                  </div>
                  {task.status !== 'completed' && (
                    <>
                      <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-300 ${task.status === 'error' ? 'bg-destructive' : 'bg-gradient-to-r from-blue-600 to-violet-600'}`} style={{ width: `${task.progress}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground font-medium">
                        {task.status === 'error' ? (task.error || 'Upload failed — tap retry')
                          : `${formatSize(task.uploadedBytes)} / ${formatSize(task.totalBytes)} · ${task.progress}%${task.speed ? ` · ${formatSize(task.speed)}/s` : ''}${task.eta ? ` · ${fmtTime(task.eta)}` : ''}`}
                      </p>
                    </>
                  )}
                </div>
              ))}
            </div>
            {tasks.filter(t=>t.status==='pending').length > 0 && <p className="mt-2 text-xs font-bold text-muted-foreground">{countLabel(tasks.filter(t=>t.status==='pending').length, 'file')} waiting in queue</p>}
            {completed.length > 0 && (
              <div className="mt-2">
                <button onClick={() => setShowCompleted(v=>!v)} className="w-full rounded-2xl bg-emerald-500/10 px-3 py-2 text-left text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  ✓ {completed.length} completed {showCompleted ? '▲' : '▼'}
                </button>
                {showCompleted && <div className="mt-1.5 space-y-1 max-h-32 overflow-y-auto">{completed.slice(-20).reverse().map(t=>(<p key={t.id} className="truncate rounded-xl bg-white/40 dark:bg-white/5 px-2.5 py-1.5 text-xs font-semibold">✓ {t.file.name}</p>))}</div>}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 24 }}
        drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={0.35}
        onDragStart={() => { ringDragged.current = true; }}
        onDragEnd={(_, info) => {
          if (info.offset.y < -36 || info.velocity.y < -400) setExpanded(true);
          else if (info.offset.y > 36 || info.velocity.y > 400) setExpanded(false);
          setTimeout(() => { ringDragged.current = false; }, 60);
        }}
        onClick={() => { if (!ringDragged.current) setExpanded(v => !v); }} aria-label={allDone ? 'Upload complete' : `Uploading ${pct} percent, tap for details`}
        className="relative w-16 h-16 rounded-full glass-strong flex items-center justify-center active:scale-90 transition-transform touch-none">
        <svg viewBox="0 0 64 64" className="absolute inset-0 w-full h-full -rotate-90">
          <defs><linearGradient id="upGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#2563eb" /><stop offset="100%" stopColor="#7c3aed" /></linearGradient></defs>
          <circle cx="32" cy="32" r={R} fill="none" strokeWidth="5" className="stroke-muted" />
          <circle cx="32" cy="32" r={R} fill="none" stroke={errors.length ? '#ef4444' : 'url(#upGrad)'} strokeWidth="5" strokeLinecap="round"
            strokeDasharray={CIRC} strokeDashoffset={CIRC - (CIRC * pct) / 100} className="transition-all duration-300" />
        </svg>
        {allDone ? (
          <span className="mi-pop w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40"><Check className="w-5 h-5" strokeWidth={3} /></span>
        ) : errors.length && !active.length ? (
          <AlertCircle className="w-6 h-6 text-destructive" />
        ) : (
          <span className="text-center leading-none">
            <span className="block text-sm font-extrabold text-foreground">{pct}%</span>
            {visible.length > 1 && <span className="block text-[11px] font-bold text-muted-foreground mt-0.5">{completed.length}/{visible.length}</span>}
          </span>
        )}
        {visible.length > 1 && !allDone && (
          <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white text-[11px] font-bold flex items-center justify-center shadow">{visible.length}</span>
        )}
      </motion.button>
      {current && !expanded && active.length > 0 && (
        <span className="glass rounded-full px-2.5 py-1 text-xs font-bold text-muted-foreground max-w-[10rem] truncate">{current.file.name}</span>
      )}
    </div>
  );
}
