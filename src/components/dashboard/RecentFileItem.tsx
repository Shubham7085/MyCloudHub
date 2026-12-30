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
      case 'folder': return <Folder className="w-6 h-6 text-white" />;
      case 'document': return <FileText className="w-6 h-6 text-white" />;
      case 'image': return <ImageIcon className="w-6 h-6 text-white" />;
      case 'video': return <Video className="w-6 h-6 text-white" />;
      default: return <File className="w-6 h-6 text-white" />;
    }
  };
  const when = formatDate(modifiedAt.toISOString());
  return (
    <div onClick={onClick} className="group cursor-pointer hover:bg-white/40 dark:hover:bg-white/5 transition-colors px-4 py-4 flex items-center gap-4">
      {thumbnailUrl ? (
        <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-white/50 dark:border-white/10 bg-muted" onError={(e:any)=>{e.currentTarget.style.display='none';}} />
      ) : (
        <div className={`w-14 h-14 rounded-2xl shrink-0 flex items-center justify-center shadow-md shadow-black/10 bg-gradient-to-br ${type === 'image' ? 'from-orange-400 to-red-500' : type === 'video' ? 'from-violet-400 to-purple-600' : type === 'document' ? 'from-teal-400 to-emerald-600' : type === 'folder' ? 'from-sky-400 to-blue-600' : 'from-slate-400 to-slate-600'}`}>{icon()}</div>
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
