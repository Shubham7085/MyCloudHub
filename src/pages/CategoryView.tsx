import { useEffect, useMemo, useState, useCallback } from 'react';
import { toast, confirmDialog } from '../store/toastStore';
import { useParams, useNavigate } from 'react-router-dom';
import { Image as ImageIcon, Video, FileText, Music, FileUp, Copy, Trash2, HardDrive, Inbox, Sparkles } from 'lucide-react';
import { FileFilterBar } from '../components/dashboard/FileFilterBar';
import { applyFileFilters, defaultFilters, FileFilterState } from '../lib/fileFilters';
import { analyzeImageFile } from '../lib/aiClient';
import { BulkAiAnalyze } from '../components/dashboard/BulkAiAnalyze';
import { usePrefsStore } from '../store/prefsStore';
import { BackButton } from '../components/ui/BackButton';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { formatSize, formatDate, getFileIcon, isFolder, driveThumbUrl } from '../lib/fileUtils';
import { fetchAllDriveFiles, filterByCategory, findDuplicateGroups, trashFile, SmartFile, SmartCategoryKey } from '../lib/smartFiles';

const META: Record<SmartCategoryKey, { label: string; icon: any; grad: string }> = {
  images: { label: 'Photos', icon: ImageIcon, grad: 'from-rose-400 to-pink-500' },
  videos: { label: 'Videos', icon: Video, grad: 'from-violet-400 to-purple-600' },
  documents: { label: 'Documents', icon: FileText, grad: 'from-sky-400 to-blue-600' },
  audio: { label: 'Audio', icon: Music, grad: 'from-emerald-400 to-teal-500' },
  large: { label: 'Large Files', icon: FileUp, grad: 'from-amber-400 to-orange-500' },
  duplicates: { label: 'Duplicates', icon: Copy, grad: 'from-indigo-400 to-violet-500' },
};

export function CategoryView() {
  const { type } = useParams<{ type: string }>();
  const category = (type && type in META ? type : 'images') as SmartCategoryKey;
  const meta = META[category];
  const navigate = useNavigate();
  const [allFiles, setAllFiles] = useState<SmartFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filters, setFilters] = useState<FileFilterState>(defaultFilters);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [aiInfo, setAiInfo] = useState<Record<string, string>>({});
  const aiEnabled = usePrefsStore(s => s.aiEnabled);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAllFiles(await fetchAllDriveFiles());
      setError(null);
    } catch {
      setError('Files load nahi ho payi. Dobara try karo.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Same dataset + same filter the Dashboard tile counted from.
  const files = useMemo(() => applyFileFilters(filterByCategory(allFiles, category), filters), [allFiles, category, filters]);
  const driveOptions = useMemo(() => [...new Map(allFiles.map(f => [f.driveId, { id: f.driveId, name: f.driveName }])).values()], [allFiles]);
  const handleAnalyze = async (file: SmartFile) => { setAnalyzingId(file.id); try { const ai = await analyzeImageFile(file); setAiInfo(p => ({ ...p, [file.id]: ai.caption + (ai.tags.length ? ' • ' + ai.tags.join(', ') : '') })); toast('AI tags lag gaye — ab search me milegi.', 'success'); } catch (e:any) { toast(e?.message || 'AI analyze nahi ho paya', 'error'); } finally { setAnalyzingId(null); } };
  const dupGroups = useMemo(
    () => (category === 'duplicates' ? findDuplicateGroups(allFiles) : []),
    [allFiles, category]
  );
  const totalSize = files.reduce((a, f) => a + (f.size ? parseInt(f.size, 10) : 0), 0);

  const handleFileClick = (file: SmartFile) => {
    if (isFolder(file.mimeType)) {
      navigate(`/drives/${file.driveId}`, { state: { initialFolder: { id: file.id, name: file.name } } });
    } else if (file.mimeType.includes('image') || file.mimeType.includes('video')) {
      setPreviewFile({ ...file, driveId: file.driveId });
    } else if (file.webViewLink) {
      window.open(file.webViewLink, '_blank');
    }
  };

  const handleDelete = async (file: SmartFile) => {
    if (!(await confirmDialog(`"${file.name}" ko trash me bheju?`, 'Ye Drive ke trash se wapas la sakte ho.', 'Trash'))) return;
    setDeletingId(`${file.driveId}-${file.id}`);
    try {
      if (await trashFile(file)) {
        setAllFiles(prev => prev.filter(f => !(f.id === file.id && f.driveId === file.driveId)));
      } else {
        toast('Delete nahi ho paya, dobara try karo.', 'error');
      }
    } catch {
      toast('Delete nahi ho paya, dobara try karo.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const renderRow = (file: SmartFile, showDelete: boolean) => (
    <div
      key={`${file.driveId}-${file.id}`}
      className="flex items-center gap-3.5 px-4 py-3 hover:bg-muted/50 transition-colors cursor-pointer"
      onClick={() => handleFileClick(file)}
    >
      {file.thumbnailLink ? (
        <img src={driveThumbUrl(file.driveId, file.id, 300) || file.thumbnailLink} referrerPolicy="no-referrer" loading="lazy" onError={(e:any)=>{e.currentTarget.style.display='none';}} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
      ) : (
        <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center shrink-0">{getFileIcon(file.mimeType)}</div>
      )}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm text-foreground truncate">{file.name}</p>
        {aiInfo[file.id] && <p className="text-[11px] text-violet-600 dark:text-violet-300 mt-0.5 truncate">✨ {aiInfo[file.id]}</p>}
        <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
          <HardDrive className="w-3 h-3 shrink-0" />
          <span className="truncate">{file.driveName || 'Google Drive'}</span>
          <span className="shrink-0">• {formatDate(file.modifiedTime)}</span>
        </p>
      </div>
      <span className="text-sm font-semibold text-muted-foreground shrink-0">{formatSize(file.size)}</span>
      {aiEnabled && file.mimeType.includes('image') && (
        <Button variant="ghost" size="sm" className="text-violet-600 h-9 px-2.5 shrink-0" disabled={analyzingId === file.id}
          onClick={(e) => { e.stopPropagation(); handleAnalyze(file); }}>
          <Sparkles className="w-4 h-4 mr-1" />{analyzingId === file.id ? '…' : 'AI'}
        </Button>
      )}
      {showDelete && (
        <Button
          variant="ghost" size="sm"
          className="text-destructive h-9 px-2.5 shrink-0"
          disabled={deletingId === `${file.driveId}-${file.id}`}
          onClick={(e) => { e.stopPropagation(); handleDelete(file); }}
        >
          <Trash2 className="w-4 h-4 mr-1" />
          {deletingId === `${file.driveId}-${file.id}` ? '...' : 'Delete'}
        </Button>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 lg:p-8 space-y-5 pb-24">
      <div className="flex items-center gap-3.5">
        <BackButton />
        <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${meta.grad} text-white flex items-center justify-center shadow-lg shrink-0`}>
          <meta.icon className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{meta.label}</h1>
          <p className="text-sm text-muted-foreground font-medium">
            {loading ? 'Loading…' : `${files.length} files • ${formatSize(totalSize)} • sab connected drives se`}
          </p>
        </div>
      </div>

      {category === 'images' && aiEnabled && <BulkAiAnalyze onTagged={(f, caption, tags) => setAiInfo(p => ({ ...p, [f.id]: caption + (tags.length ? ' • ' + tags.join(', ') : '') }))} />}
      <FileFilterBar value={filters} onChange={setFilters} drives={driveOptions} />
      {loading ? (
        <div className="glass rounded-[1.75rem] p-4 space-y-3">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="w-14 h-14 rounded-2xl" />
              <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
              <Skeleton className="h-4 w-14" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="glass rounded-[1.75rem] p-10 text-center space-y-3">
          <p className="text-destructive font-semibold">{error}</p>
          <Button variant="outline" onClick={load}>Try Again</Button>
        </div>
      ) : files.length === 0 ? (
        <div className="glass rounded-[1.75rem] p-10 flex flex-col items-center text-center gap-2">
          <Inbox className="w-8 h-8 text-muted-foreground" />
          <p className="font-semibold text-foreground">Is category me koi file nahi hai</p>
          <p className="text-sm text-muted-foreground">Recent files ke hisaab se yahan kuch nahi mila.</p>
        </div>
      ) : category === 'duplicates' ? (
        <div className="space-y-4">
          {dupGroups.map(group => (
            <section key={group.key} className="glass rounded-[1.75rem] overflow-hidden shadow-sm">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border/50">
                <p className="font-bold text-sm text-foreground truncate">{group.name}</p>
                <span className="text-xs font-bold bg-destructive/10 text-destructive px-2.5 py-1 rounded-full shrink-0">
                  {group.files.length} copies • {formatSize(group.wasted)} extra
                </span>
              </div>
              <div className="divide-y divide-border/50">
                {group.files.map(f => renderRow(f, true))}
              </div>
            </section>
          ))}
          <p className="text-[11px] text-muted-foreground">Duplicate = ek hi naam aur ek hi size wali files. Delete karne par file Drive trash me jayegi, wapas la sakte ho.</p>
        </div>
      ) : (
        <div className="glass rounded-[1.75rem] overflow-hidden shadow-sm">
          <div className="divide-y divide-border/50">
            {files.map(f => renderRow(f, false))}
          </div>
        </div>
      )}

      <FilePreviewModal file={previewFile} files={files.filter((f:any) => f.mimeType?.includes('image') || f.mimeType?.includes('video'))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
