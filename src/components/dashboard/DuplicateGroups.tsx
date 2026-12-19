import { useMemo, useState } from 'react';
import { CheckCheck, HardDrive, Trash2, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatSize, formatDate, getFileIcon, driveThumbUrl } from '../../lib/fileUtils';
import { DuplicateGroup, SmartFile, batchDeleteFiles } from '../../lib/smartFiles';
import { toast, confirmDialog } from '../../store/toastStore';
import { notifyDone, notifyProgress, clearProgress } from '../../lib/notify';

const keyOf = (f: SmartFile) => `${f.driveId}-${f.id}`;
// Keep the earliest copy in each group; everything after it is "extra".
const sorted = (g: DuplicateGroup) => [...g.files].sort((a, b) => (a.modifiedTime || '').localeCompare(b.modifiedTime || ''));

export function DuplicateGroups({ groups, onDeleted }: { groups: DuplicateGroup[]; onDeleted: (keys: Set<string>) => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; freed: number; totalSize: number } | null>(null);
  const all = useMemo(() => groups.flatMap(g => sorted(g)), [groups]);
  const extra = useMemo(() => groups.flatMap(g => sorted(g).slice(1)), [groups]);
  // The earliest (KEEP) copy of each group can never be selected for
  // deletion, so at least one copy of every file always survives.
  const keepKeys = useMemo(() => new Set(groups.map(g => keyOf(sorted(g)[0])).filter(Boolean)), [groups]);
  const selectedFiles = all.filter(f => selected.has(keyOf(f)) && !keepKeys.has(keyOf(f)));
  const selectedSize = selectedFiles.reduce((a, f) => a + (parseInt(f.size || '0', 10) || 0), 0);

  const toggle = (f: SmartFile) => { if (keepKeys.has(keyOf(f))) return; setSelected(prev => {
    const next = new Set(prev);
    if (next.has(keyOf(f))) next.delete(keyOf(f)); else next.add(keyOf(f));
    return next;
  }); };

  const bulkDelete = async () => {
    if (!selectedFiles.length || busy) return;
    const ok = await confirmDialog(
      `Move ${selectedFiles.length} duplicate${selectedFiles.length === 1 ? '' : 's'} to trash (${formatSize(selectedSize)})?`,
      'The KEEP copy (earliest) in each group stays — it cannot be selected. Trashed copies can be restored from Trash within 30 days.',
      'Move to trash');
    if (!ok) return;
    setBusy(true);
    const total = selectedFiles.length; const totalSize = selectedSize;
    const done = new Set<string>(); let failed = 0; let finished = 0; let freed = 0;
    const report = (force = false) => {
      const pct = total ? Math.round((finished / total) * 100) : 100;
      setProgress({ done: finished, total, freed, totalSize });
      notifyProgress('duplicates', 'Deleting duplicates',
        `${pct}% · Deleting ${finished} of ${total} · ${formatSize(freed)} freed · ${total - finished} remaining`, pct, force);
    };
    report(true);
    // Group by drive, send chunks of 10 to the server batch endpoint
    // (10 concurrent Drive deletes server-side), 4 chunk requests at once.
    const byId = new Map(selectedFiles.map(f => [f.id, f]));
    const chunks: { driveId: string; files: SmartFile[] }[] = [];
    const perDrive = new Map<string, SmartFile[]>();
    for (const f of selectedFiles) perDrive.set(f.driveId, [...(perDrive.get(f.driveId) || []), f]);
    for (const [driveId, files] of perDrive)
      for (let i = 0; i < files.length; i += 10) chunks.push({ driveId, files: files.slice(i, i + 10) });
    const queue = [...chunks];
    const worker = async () => {
      for (;;) {
        const chunk = queue.shift(); if (!chunk) return;
        let deleted: string[] = [];
        try { deleted = (await batchDeleteFiles(chunk.driveId, chunk.files.map(f => f.id))).deleted; }
        catch { deleted = []; }
        for (const f of chunk.files) {
          if (deleted.includes(f.id)) { done.add(keyOf(f)); freed += parseInt(f.size || '0', 10) || 0; }
          else failed++;
          finished++;
        }
        report();
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, worker));
    report(true); clearProgress('duplicates');
    setBusy(false); setProgress(null);
    setSelected(new Set());
    if (done.size) onDeleted(done);
    notifyDone(failed ? 'Duplicates cleanup' : 'Duplicates removed',
      `${done.size} duplicate${done.size === 1 ? '' : 's'} moved to trash (${formatSize(freed)} frees up after 30 days or when trash is emptied)${failed ? `, ${failed} could not be moved` : ''}.`,
      failed ? 'error' : 'success', 'duplicates');
  };

  return (
    <div className="space-y-4">
      <div className="glass rounded-[1.75rem] p-4 flex flex-wrap items-center gap-2">
        <Button size="sm" className="gap-1.5" onClick={() => setSelected(new Set(extra.map(keyOf)))}>
          <CheckCheck className="w-4 h-4" /> Smart select extra copies ({extra.length} • {formatSize(extra.reduce((a,f)=>a+(parseInt(f.size||'0',10)||0),0))} to free)
        </Button>
        {selectedFiles.length > 0 && (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSelected(new Set())}>
            <X className="w-4 h-4" /> Clear
          </Button>
        )}
        <span className="text-xs text-muted-foreground">The earliest copy is marked KEEP and cannot be selected. Tick the extra copies you want to remove.</span>
      </div>

      {groups.map(group => {
        const files = sorted(group);
        return (
          <section key={group.key} className="glass rounded-[1.75rem] overflow-hidden shadow-sm">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border/50">
              <p className="font-bold text-sm text-foreground truncate">{group.name}</p>
              <span className="text-xs font-bold bg-destructive/10 text-destructive px-2.5 py-1 rounded-full shrink-0">
                {files.length} copies • {formatSize(group.wasted)} extra
              </span>
            </div>
            <div className="divide-y divide-border/50">
              {files.map((f, i) => {
                const isKeep = i === 0;
                const checked = !isKeep && selected.has(keyOf(f));
                return (
                  <label key={keyOf(f)} title={isKeep ? 'Kept copy — this one cannot be deleted here' : undefined}
                    className={`flex items-center gap-3 px-4 py-3 transition-colors ${isKeep ? 'cursor-not-allowed' : 'cursor-pointer'} ${checked ? 'bg-destructive/5' : isKeep ? '' : 'hover:bg-muted/50'}`}>
                    <input type="checkbox" checked={checked} disabled={isKeep} onChange={() => toggle(f)}
                      aria-label={isKeep ? `${f.name} on ${f.driveName || 'Google Drive'} is the kept copy and cannot be selected` : `Select ${f.name} on ${f.driveName || 'Google Drive'}`}
                      className="w-5 h-5 shrink-0 accent-violet-600 disabled:opacity-40" />
                    {f.thumbnailLink ? (
                      <img src={driveThumbUrl(f.driveId, f.id, 300) || f.thumbnailLink} referrerPolicy="no-referrer" loading="lazy" alt=""
                        onError={(e: any) => { e.currentTarget.style.display = 'none'; }} className="w-12 h-12 rounded-2xl object-cover shrink-0" />
                    ) : (
                      <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center shrink-0">{getFileIcon(f.mimeType)}</div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-foreground truncate flex items-center gap-2">
                        <span className="truncate">{f.name}</span>
                        {i === 0 && <span className="shrink-0 text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full">KEEP</span>}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1">
                        <HardDrive className="w-3 h-3 shrink-0" />
                        <span className="truncate">{f.driveName || 'Google Drive'}</span>
                        <span className="shrink-0">• {formatDate(f.modifiedTime)}</span>
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-muted-foreground shrink-0">{formatSize(f.size)}</span>
                  </label>
                );
              })}
            </div>
          </section>
        );
      })}
      <p className="text-[11px] text-muted-foreground">Duplicate means the same content (checksum) or the same name and size, across all drives. Deleted copies go to Trash and can be restored within 30 days.</p>

      {(selectedFiles.length > 0 || progress) && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 z-40 glass rounded-3xl shadow-2xl px-4 py-3 w-[min(94vw,26rem)]">
          {progress ? (
            <div>
              <div className="flex items-center justify-between gap-2 text-sm font-bold">
                <span>Deleting {progress.done} of {progress.total}</span>
                <span>{progress.total ? Math.round((progress.done / progress.total) * 100) : 100}%</span>
              </div>
              <div className="mt-2 h-2.5 rounded-full bg-muted overflow-hidden" role="progressbar"
                aria-valuenow={progress.total ? Math.round((progress.done / progress.total) * 100) : 100} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-fuchsia-500 transition-all duration-300"
                  style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {formatSize(progress.freed)} freed of {formatSize(progress.totalSize)} • {progress.total - progress.done} remaining
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-bold whitespace-nowrap">{selectedFiles.length} selected • {formatSize(selectedSize)}</span>
              <Button size="sm" variant="destructive" className="gap-1.5 rounded-full" disabled={busy} onClick={bulkDelete}>
                <Trash2 className="w-4 h-4" /> Move to trash
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
