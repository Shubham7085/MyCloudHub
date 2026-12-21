import { File, FileText, Image as ImageIcon, Video, Folder, MoreVertical, CloudCheck, Star } from 'lucide-react';
import { formatSize, formatDate } from '../../lib/fileUtils';

interface RecentFileProps {
  key?: string | number;
  name: string; size: number; modifiedAt: Date;
  type: 'folder' | 'document' | 'image' | 'video' | 'other';
  driveName: string; thumbnailUrl?: string;
  owner?: { name: string; avatarUrl: string }; isStarred?: boolean; onClick?: () => void; onActions?: () => void;
}

export function RecentFileItem({ name, size, modifiedAt, type, thumbnailUrl, isStarred = false, onClick, onActions }: RecentFileProps) {
  const icon = () => {
    switch (type) {
      case 'folder': return <Folder className="w-6 h-6 text-blue-500 fill-blue-500/20" />;
      case 'document': return <FileText className="w-6 h-6 text-blue-600" />;
      case 'image': return <ImageIcon className="w-6 h-6 text-emerald-500" />;
      case 'video': return <Video className="w-6 h-6 text-violet-500" />;
      default: return <File className="w-6 h-6 text-slate-500" />;
    }
  };
  const when = formatDate(modifiedAt.toISOString());
  return (
    <div onClick={onClick} className="group cursor-pointer hover:bg-muted/40 transition-colors px-4 py-3 flex items-center gap-3.5">
      {thumbnailUrl ? (
        <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-white/50 dark:border-white/10 bg-muted" onError={(e:any)=>{e.currentTarget.style.display='none';}} />
      ) : (
        <div className="w-14 h-14 rounded-2xl shrink-0 flex items-center justify-center bg-muted/70">{icon()}</div>
      )}
      <div className="min-w-0 flex-1">
        <h4 className="text-sm font-bold text-foreground break-all line-clamp-2 leading-snug group-hover:text-blue-600 transition-colors flex items-center gap-1.5">{name}{isStarred && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />}</h4>
        <p className="text-xs text-muted-foreground font-medium mt-0.5 truncate">{size ? `${formatSize(size)} • ` : ''}{when}</p>
      </div>
      <CloudCheck className="w-5 h-5 text-blue-500 shrink-0 hidden sm:block" />
      {onActions && (
        <button type="button" aria-label={`Actions for ${name}`} title="File actions"
          onClick={(e) => { e.stopPropagation(); onActions(); }}
          className="tap44 w-10 h-10 -mr-1 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted active:scale-90 transition-transform">
          <MoreVertical className="w-5 h-5" />
        </button>
      )}
    </div>
  );
}
