import { MoreVertical, Folder, Check } from 'lucide-react';
import { useRef, useState } from 'react';
import { haptic } from '../../lib/haptics';
import { formatSize, formatDate, getFileIcon, isFolder, directThumbUrl } from '../../lib/fileUtils';

export function FileListItem({ file, driveId, onClick, onActions, selected, selectMode, onLongPress }: {
  file: any; driveId?: string; onClick: () => void; onActions: () => void;
  selected?: boolean; selectMode?: boolean; onLongPress?: () => void;
}) {
  const timer = useRef<any>(null); const longFired = useRef(false);
  const [pressing, setPressing] = useState(false);
  const thumb = directThumbUrl({...file, driveId: driveId || file.driveId}, 300);
  const showThumb = thumb && (file.mimeType?.includes('image') || file.mimeType?.includes('video'));
  return (
    <div onClick={() => { if (!longFired.current) onClick(); longFired.current = false; }}
      onPointerDown={() => { setPressing(true); if (!onLongPress) return; longFired.current = false; timer.current = setTimeout(() => { longFired.current = true; haptic(30); onLongPress(); }, 500); }}
      onPointerUp={() => { setPressing(false); clearTimeout(timer.current); }} onPointerLeave={() => { setPressing(false); clearTimeout(timer.current); }} onPointerCancel={() => { setPressing(false); clearTimeout(timer.current); }}
      onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress(); } }}
      className={`press-dip glass rounded-[1.4rem] px-3 py-2.5 flex items-center gap-3 cursor-pointer h-full select-none ${pressing ? 'is-pressing' : ''} ${selected ? 'ring-2 ring-violet-500 bg-violet-500/10' : ''}`}>
      {selectMode && (
        <span className={`w-6 h-6 shrink-0 rounded-full border-2 flex items-center justify-center ${selected ? 'bg-violet-600 border-violet-600 text-white' : 'border-muted-foreground/40 text-transparent'}`}><Check className="w-4 h-4" /></span>
      )}
      {showThumb ? (
        <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer"
          onError={(e: any) => { e.currentTarget.style.display = 'none'; }}
          className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-white/50 dark:border-white/10" />
      ) : (
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500/15 to-violet-500/15 flex items-center justify-center shrink-0">
          {isFolder(file.mimeType) ? <Folder className="w-6 h-6 text-blue-500 fill-blue-500/20" /> : getFileIcon(file.mimeType)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-foreground leading-snug break-all line-clamp-2" title={file.name}>{file.name}</p>
        <p className="text-xs text-muted-foreground font-medium mt-0.5 truncate">
          {isFolder(file.mimeType) ? 'Folder' : formatSize(file.size)}
          {file.modifiedTime ? ` · ${formatDate(file.modifiedTime)}` : ''}
          {file.driveName ? ` · ${file.driveName}` : ''}
          {file.trashedTime ? (() => { const d = Math.max(0, 30 - Math.floor((Date.now() - new Date(file.trashedTime).getTime()) / 86400000)); return ` · ${d} ${d === 1 ? 'day' : 'days'} left in trash`; })() : ''}
        </p>
      </div>
      <button aria-label="File actions" onClick={(e) => { e.stopPropagation(); onActions(); }}
        className="tap44 w-9 h-9 shrink-0 rounded-full bg-white/50 dark:bg-white/10 border border-white/60 dark:border-white/15 flex items-center justify-center text-foreground active:scale-90 transition-transform">
        <MoreVertical className="w-4.5 h-4.5" />
      </button>
    </div>
  );
}
