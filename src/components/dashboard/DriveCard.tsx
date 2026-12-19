import { HardDrive, CheckCircle2, RefreshCw, Unlink, MoreVertical } from 'lucide-react';
import { formatSize } from '../../lib/fileUtils';

interface DriveCardProps {
  key?: string | number;
  id: string; name: string; email: string; usedSpace: number; totalSpace: number;
  type: 'google' | 'onedrive' | 'dropbox' | 'mega' | 's3' | 'webdav';
  color?: string; lastSync?: Date; status?: 'healthy' | 'syncing' | 'error';
  onSync?: (id: string) => void; onDisconnect?: (id: string) => void; onOpen?: (id: string) => void;
}

function DriveLogo() {
  return (
    <svg viewBox="0 0 48 42" className="w-9 h-9 shrink-0" aria-hidden="true">
      <path d="M16.5 4 4 25.5 11.5 38 24 16.5Z" fill="#34a853"/>
      <path d="M31.5 4h-15L29 25.5h15Z" fill="#fbbc04"/>
      <path d="M11.5 38h25L44 25.5H14Z" fill="#4285f4" transform="translate(-2.5 0)"/>
    </svg>
  );
}

export function DriveCard({ id, name, email, usedSpace, totalSpace, type, status = 'healthy', onSync, onDisconnect, onOpen }: DriveCardProps) {
  const pct = totalSpace > 0 ? Math.min(100, (usedSpace / totalSpace) * 100) : 0;
  const free = Math.max(0, totalSpace - usedSpace);
  return (
    <div onClick={() => onOpen?.(id)} className="bg-card rounded-[1.75rem] border border-border/60 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all p-5 cursor-pointer">
      <div className="flex items-start gap-3">
        {type === 'google' ? <DriveLogo /> : <div className="w-9 h-9 rounded-xl bg-indigo-500 text-white flex items-center justify-center shrink-0"><HardDrive className="w-5 h-5" /></div>}
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-foreground truncate">{name}</h3>
          <p className="text-xs text-muted-foreground truncate">{email}</p>
        </div>
        <div className="flex shrink-0 -mr-2">
          <button aria-label="Sync drive" title="Sync" className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-blue-600 hover:bg-muted" onClick={(e) => { e.stopPropagation(); onSync?.(id); }}><RefreshCw className={`h-4 w-4 ${status === 'syncing' ? 'animate-spin' : ''}`} /></button>
          <button aria-label="Disconnect drive" title="Disconnect" className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-red-500 hover:bg-muted" onClick={(e) => { e.stopPropagation(); onDisconnect?.(id); }}><Unlink className="h-4 w-4" /></button>
          <span className="h-8 w-6 flex items-center justify-center text-muted-foreground"><MoreVertical className="h-4 w-4" /></span>
        </div>
      </div>
      <div className="mt-5 h-2 rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-700 ${pct > 90 ? 'bg-red-500' : pct > 75 ? 'bg-amber-400' : 'bg-gradient-to-r from-blue-500 via-teal-400 to-emerald-400'}`} style={{ width: `${Math.max(pct, usedSpace > 0 ? 2 : 0)}%` }} />
      </div>
      <div className="flex items-center justify-between mt-2.5 text-xs font-semibold">
        <span className="text-muted-foreground">{formatSize(usedSpace)} of {formatSize(totalSpace)}</span>
        <span className="text-emerald-600">{formatSize(free)} free</span>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold mt-3">
        {status === 'healthy' && <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /><span className="text-emerald-600">Healthy</span></>}
        {status === 'syncing' && <><RefreshCw className="w-3.5 h-3.5 text-blue-500 animate-spin" /><span className="text-blue-600">Syncing</span></>}
        {status === 'error' && <><CheckCircle2 className="w-3.5 h-3.5 text-red-500" /><span className="text-red-600">Error — reconnect may be needed</span></>}
        <span className="ml-auto text-muted-foreground">{pct.toFixed(pct < 1 && pct > 0 ? 2 : 1)}% used</span>
      </div>
    </div>
  );
}
