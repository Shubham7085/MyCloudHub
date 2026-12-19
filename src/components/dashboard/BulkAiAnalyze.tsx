import { useEffect, useRef, useState } from 'react';
import { Sparkles, Square, Play } from 'lucide-react';
import { Button } from '../ui/Button';
import { analyzeImageFile, fetchAiIndexed, isQuotaError } from '../../lib/aiClient';
import { fetchAllDriveFiles, SmartFile } from '../../lib/smartFiles';
import { toast } from '../../store/toastStore';

type Phase = 'idle' | 'running' | 'paused' | 'stopped' | 'done';

// "Sab photo par AI lagao" — bulk analyze every untagged photo.
// 2 parallel workers, already-tagged skipped, Stop anytime, and on
// Gemini free-quota / rate-limit errors it pauses with Resume instead
// of failing the whole batch. Resume re-checks the index, so photos
// tagged in the meantime are skipped too.
export function BulkAiAnalyze({ onTagged }: { onTagged?: (file: SmartFile, caption: string, tags: string[]) => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [failed, setFailed] = useState(0);
  const [untagged, setUntagged] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const stopRef = useRef(false);
  const remainingRef = useRef<SmartFile[]>([]);

  const refreshCount = async () => {
    try {
      const [files, indexed] = await Promise.all([fetchAllDriveFiles(), fetchAiIndexed()]);
      const photos = files.filter(f => f.mimeType?.startsWith('image/'));
      setUntagged(photos.filter(f => !indexed.has(`${f.driveId}_${f.id}`)).length);
    } catch { /* count is best-effort */ }
  };
  useEffect(() => { refreshCount(); }, []);

  const runQueue = async (queue: SmartFile[]) => {
    stopRef.current = false;
    setPhase('running'); setMessage('');
    let idx = 0, quotaHit = false;
    const worker = async () => {
      while (!stopRef.current && !quotaHit) {
        const file = queue[idx++];
        if (!file) return;
        try {
          const ai = await analyzeImageFile(file);
          setDone(d => d + 1);
          onTagged?.(file, ai.caption, ai.tags);
        } catch (e: any) {
          if (isQuotaError(e)) {
            quotaHit = true;
            // put current file back at the front for resume
            remainingRef.current = [file, ...queue.slice(idx)];
            setMessage(e?.message || 'Gemini free limit khatm ho gayi hai — kuch der baad Resume dabao.');
          } else {
            setFailed(f => f + 1);
            setDone(d => d + 1);
          }
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (quotaHit) { setPhase('paused'); }
    else if (stopRef.current) {
      remainingRef.current = queue.slice(idx);
      setPhase('stopped'); setMessage('Rok diya. Resume dabane par bachi hui photos se aage badhega.');
    } else {
      remainingRef.current = [];
      setPhase('done'); setMessage('Sab photo par AI tags lag gaye. Ab search me milengi.');
      toast('Sab photo par AI tags lag gaye.', 'success');
    }
    refreshCount();
  };

  const start = async (resume: boolean) => {
    try {
      const indexed = await fetchAiIndexed();
      let queue: SmartFile[];
      if (resume && remainingRef.current.length) {
        queue = remainingRef.current.filter(f => !indexed.has(`${f.driveId}_${f.id}`));
        setSkipped(s => s + (remainingRef.current.length - queue.length));
      } else {
        const files = await fetchAllDriveFiles();
        const photos = files.filter(f => f.mimeType?.startsWith('image/'));
        queue = photos.filter(f => !indexed.has(`${f.driveId}_${f.id}`));
        setSkipped(photos.length - queue.length);
        setDone(0); setFailed(0);
      }
      setTotal(queue.length);
      if (!queue.length) { setPhase('done'); setMessage('Sab photo par pehle se AI tags lage hain.'); return; }
      await runQueue(queue);
    } catch (e: any) {
      toast(e?.message || 'Photos load nahi ho payi', 'error');
    }
  };

  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="glass rounded-[1.75rem] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="font-bold text-sm text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-500" /> Sab photo par AI lagao</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {phase === 'running' ? `${done}/${total} photo ho gayi${skipped ? ` · ${skipped} pehle se tagged skip` : ''}${failed ? ` · ${failed} fail` : ''}`
              : untagged === null ? 'Purani sab photo par ek saath tags lagenge, tagged wali skip hongi.'
              : untagged === 0 ? 'Sab photo par pehle se AI tags lage hain.'
              : `${untagged} photo par abhi AI tags nahi lage hain.`}
          </p>
        </div>
        {phase === 'running' ? (
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => { stopRef.current = true; }}>
            <Square className="w-4 h-4 mr-1" /> Stop
          </Button>
        ) : phase === 'paused' || phase === 'stopped' ? (
          <Button size="sm" className="shrink-0" onClick={() => start(true)}>
            <Play className="w-4 h-4 mr-1" /> Resume
          </Button>
        ) : (
          <Button size="sm" className="shrink-0" disabled={untagged === 0} onClick={() => start(false)}>
            <Sparkles className="w-4 h-4 mr-1" /> Analyze all photos
          </Button>
        )}
      </div>
      {(phase === 'running' || phase === 'paused' || phase === 'stopped') && total > 0 && (
        <div className="h-2.5 rounded-full bg-muted/70 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      {message && <p className={`text-xs font-medium ${phase === 'paused' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>{message}</p>}
    </div>
  );
}
