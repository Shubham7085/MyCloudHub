import { useEffect, useRef, useState } from 'react';
import { Sparkles, Square, Play } from 'lucide-react';
import { Button } from '../ui/Button';
import { analyzeImageFile, fetchAiIndexed, isQuotaError } from '../../lib/aiClient';
import { fetchAllDriveFiles, SmartFile } from '../../lib/smartFiles';
import { toast } from '../../store/toastStore';

type Phase = 'idle' | 'running' | 'paused' | 'stopped' | 'done';

// "Add AI tags to all photos" — bulk analyze every untagged photo.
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
            setMessage(e?.message || 'Gemini free limit reached — tap Resume after some time.');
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
      setPhase('stopped'); setMessage('Stopped. Resume will continue with the remaining photos.');
    } else {
      remainingRef.current = [];
      setPhase('done'); setMessage('AI tags added to all photos. They will now appear in search.');
      toast('AI tags added to all photos.', 'success');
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
      if (!queue.length) { setPhase('done'); setMessage('All photos already have AI tags.'); return; }
      await runQueue(queue);
    } catch (e: any) {
      toast(e?.message || 'Could not load photos', 'error');
    }
  };

  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="glass rounded-[1.75rem] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="font-bold text-sm text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-500" /> Add AI tags to all photos</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {phase === 'running' ? `${done}/${total} photos done${skipped ? ` · ${skipped} already tagged, skipped` : ''}${failed ? ` · ${failed} fail` : ''}`
              : untagged === null ? 'Tag all older photos at once; already-tagged photos are skipped.'
              : untagged === 0 ? 'All photos already have AI tags.'
              : `${untagged} ${untagged === 1 ? 'photo does' : 'photos do'} not have AI tags yet.`}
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
