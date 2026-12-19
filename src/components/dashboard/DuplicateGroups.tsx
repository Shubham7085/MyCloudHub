import { useMemo, useState } from 'react';
import { CheckCheck, HardDrive, Trash2, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatSize, formatDate, getFileIcon, driveThumbUrl } from '../../lib/fileUtils';
import { DuplicateGroup, SmartFile, trashFile } from '../../lib/smartFiles';
import { toast, confirmDialog } from '../../store/toastStore';
import { notifyDone } from '../../lib/notify';

const keyOf = (f: SmartFile) => `${f.driveId}-${f.id}`;
// Keep the earliest copy in each group; everything after it is "extra".
const sorted = (g: DuplicateGroup) => [...g.files].sort((a, b) => (a.modifiedTime || '').localeCompare(b.modifiedTime || ''));

export function DuplicateGroups({ groups, onDeleted }: { groups: DuplicateGroup[]; onDeleted: (keys: Set<string>) => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const all = useMemo(() => groups.flatMap(g => sorted(g)), [groups]);
  const extra = useMemo(() => groups.flatMap(g => sorted(g).slice(1)), [groups]);
  const selectedFiles = all.filter(f => selected.has(keyOf(f)));
  const selectedSize = selectedFiles.reduce((a, f) => a + (parseInt(f.size || '0', 10) || 0), 0);

  const toggle = (f: SmartFile) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(keyOf(f))) next.delete(keyOf(f)); else next.add(keyOf(f));
    return next;
  });

  const bulkDelete = async () => {
    if (!selectedFiles.length || busy) return;
    const ok = await confirmDialog(
      `Permanently delete ${selectedFiles.length} file${selectedFiles.length === 1 ? '' : 's'} (${formatSize(selectedSize)})?`,
      'One copy of each file is kept. This is permanent — deleted copies cannot be restored.',
      'Delete permanently');
    if (!ok) return;
    setBusy(true);
    const done = new Set<string>(); let failed = 0;
    for (const f of selectedFiles) {
      try { if (await trashFile(f)) done.add(keyOf(f)); else failed++; } catch { failed++; }
    }
    setBusy(false);
    setSelected(new Set());
    if (done.size) onDeleted(done);
    notifyDone(failed ? 'Duplicates cleanup' : 'Duplicates removed',
      `${done.size} duplicate${done.size === 1 ? '' : 's'} permanently deleted (${formatSize(selectedSize)} freed)${failed ? `, ${failed} could not be deleted` : ''}.`,
      failed ? 'error' : 'success', 'duplicates');
  };

  return (
    <div className="space-y-4">
      <div className="glass rounded-[1.75rem] p-4 flex flex-wrap items-center gap-2">
        <Button size="sm" className="gap-1.5" onClick={() => setSelected(new Set(extra.map(keyOf)))}>
          <CheckCheck className="w-4 h-4" /> Smart select extra copies ({extra.length} • {formatSize(extra.reduce((a,f)=>a+(parseInt(f.size||'0',10)||0),0))} to free)
        </Button>
        {selected.size > 0 && (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSelected(new Set())}>
            <X className="w-4 h-4" /> Clear
          </Button>
        )}
        <span className="text-xs text-muted-foreground">One copy of each file is kept (the earliest). Tick any copies you want to remove.</span>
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
                const checked = selected.has(keyOf(f));
                return (
                  <label key={keyOf(f)} className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors ${checked ? 'bg-destructive/5' : 'hover:bg-muted/50'}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(f)}
                      aria-label={`Select ${f.name} on ${f.driveName || 'Google Drive'}`}
                      className="w-5 h-5 shrink-0 accent-violet-600" />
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
      <p className="text-[11px] text-muted-foreground">Duplicate means the same content (checksum) or the same name and size, across all drives. Deleting is permanent and cannot be undone.</p>

      {selected.size > 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 z-40 glass rounded-full shadow-2xl px-4 py-2.5 flex items-center gap-3 max-w-[94vw]">
          <span className="text-sm font-bold whitespace-nowrap">{selected.size} selected • {formatSize(selectedSize)}</span>
          <Button size="sm" variant="destructive" className="gap-1.5 rounded-full" disabled={busy} onClick={bulkDelete}>
            <Trash2 className="w-4 h-4" /> {busy ? 'Deleting…' : 'Delete permanently'}
          </Button>
        </div>
      )}
    </div>
  );
}
