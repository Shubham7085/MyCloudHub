import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { toast, confirmDialog } from '../store/toastStore';
import { useParams, useNavigate } from 'react-router-dom';
import { Image as ImageIcon, Video, FileText, Music, FileUp, Copy, Trash2, HardDrive, Inbox, Sparkles, MoreVertical } from 'lucide-react';
import { FileFilterBar } from '../components/dashboard/FileFilterBar';
import { applyFileFilters, defaultFilters, FileFilterState } from '../lib/fileFilters';
import { analyzeImageFile } from '../lib/aiClient';
import { BulkAiAnalyze } from '../components/dashboard/BulkAiAnalyze';
import { DuplicateGroups } from '../components/dashboard/DuplicateGroups';
import { usePrefsStore } from '../store/prefsStore';
import { BackButton } from '../components/ui/BackButton';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { FileActionModal } from '../components/dashboard/FileActionModal';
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
  const [partial, setPartial] = useState(false);
  const loadingRef = useRef(false);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [actionFile, setActionFile] = useState<SmartFile | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filters, setFilters] = useState<FileFilterState>(defaultFilters);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [aiInfo, setAiInfo] = useState<Record<string, string>>({});
  const aiEnabled = usePrefsStore(s => s.aiEnabled);
  const [visible, setVisible] = useState(60);
  const [similar, setSimilar] = useState<{ tag: string; files: SmartFile[] }[]>([]);
  useEffect(() => { setVisible(60); }, [category, filters]);
  useEffect(() => {
    if (category !== 'images' || !allFiles.length) { setSimilar([]); return; }
    fetch('/api/drives/ai/index', { credentials: 'include' }).then(r => r.ok ? r.json() : { items: [] }).then(d => {
      const byKey = new Map<string, SmartFile>(allFiles.map(f => [`${f.driveId}_${f.id}`, f] as [string, SmartFile]));
      const groups = new Map<string, SmartFile[]>();
      for (const it of d.items || []) for (const t of (it.tags || []).slice(0, 6)) {
        const f = byKey.get(`${it.driveId}_${it.fileId}`); if (!f) continue;
        const arr = groups.get(t) || []; if (!arr.some(x => x.id === f.id)) arr.push(f); groups.set(t, arr);
      }
      setSimilar([...groups.entries()].filter(([, fs]) => fs.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([tag, files]) => ({ tag, files })));
    }).catch(() => setSimilar([]));
  }, [category, allFiles]);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    setPartial(false);
    let received = false;
    try {
      const files = await fetchAllDriveFiles(progress => {
        if (progress.files.length) received = true;
        setAllFiles(progress.files);
        setPartial(progress.partial);
        // Show cached/first-page photos immediately; keep loading the rest.
        if (progress.files.length) setLoading(false);
      });
      setAllFiles(files);
      if (!files.length && !received) setError(null);
    } catch {
      setAllFiles(prev => {
        if (!prev.length) setError('Could not load files. Please try again.');
        else setPartial(true);
        return prev;
      });
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Same dataset + same filter the Dashboard tile counted from.
  const files = useMemo(() => applyFileFilters(filterByCategory(allFiles, category), filters), [allFiles, category, filters]);
  const driveOptions = useMemo(() => [...new Map(allFiles.map(f => [f.driveId, { id: f.driveId, name: f.driveName }])).values()], [allFiles]);
  const handleAnalyze = async (file: SmartFile) => { setAnalyzingId(file.id); try { const ai = await analyzeImageFile(file); setAiInfo(p => ({ ...p, [file.id]: ai.caption + (ai.tags.length ? ' • ' + ai.tags.join(', ') : '') })); toast('AI tags added — it will now appear in search.', 'success'); } catch (e:any) { toast(e?.message || 'AI analysis failed', 'error'); } finally { setAnalyzingId(null); } };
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
    if (!(await confirmDialog(`Move "${file.name}" to trash?`, 'You can restore it from Trash within 30 days.', 'Move to trash'))) return;
    setDeletingId(`${file.driveId}-${file.id}`);
    try {
      if (await trashFile(file)) {
        setAllFiles(prev => prev.filter(f => !(f.id === file.id && f.driveId === file.driveId)));
      } else {
        toast('Could not delete. Please try again.', 'error');
      }
    } catch {
      toast('Could not delete. Please try again.', 'error');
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
      {(file.mimeType.includes('image') || file.mimeType.includes('video')) ? (
        <img src={driveThumbUrl(file.driveId, file.id, 300) || file.thumbnailLink} referrerPolicy="no-referrer" loading="lazy" onError={(e:any)=>{e.currentTarget.style.display='none';}} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
      ) : (
        <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center shrink-0">{getFileIcon(file.mimeType)}</div>
      )}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm text-foreground truncate">{file.name}</p>
        {aiInfo[file.id] && <p className="text-[11px] text-violet-600 dark:text-violet-300 mt-0.5 truncate">✨ {aiInfo[file.id]}</p>}
        <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1">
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
      <button type="button" aria-label={`Actions for ${file.name}`} title="File actions"
        onClick={(e) => { e.stopPropagation(); setActionFile(file); }}
        className="w-10 h-10 -mr-1 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted active:scale-90 transition-transform">
        <MoreVertical className="w-5 h-5" />
      </button>
    </div>
  );

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto px-0 py-1 md:p-2 lg:p-4 space-y-5 pb-24">
      <div className="flex items-center gap-3.5">
        <BackButton />
        <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${meta.grad} text-white flex items-center justify-center shadow-lg shrink-0`}>
          <meta.icon className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{meta.label}</h1>
          <p className="text-sm text-muted-foreground font-medium">
            {loading && !files.length ? 'Loading…' : `${files.length} files • ${formatSize(totalSize)} • from all connected drives`}
          </p>
        </div>
      </div>

      {category === 'images' && aiEnabled && <BulkAiAnalyze onTagged={(f, caption, tags) => setAiInfo(p => ({ ...p, [f.id]: caption + (tags.length ? ' • ' + tags.join(', ') : '') }))} />}
      <FileFilterBar value={filters} onChange={setFilters} drives={driveOptions} />
      {partial && !loading && (
        <div className="glass rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Some files could not be loaded. Showing the files we found.</p>
          <Button variant="outline" size="sm" onClick={load}>Try Again</Button>
        </div>
      )}
      {loading && allFiles.length === 0 ? (
        <div className="glass rounded-[1.75rem] p-4 space-y-3">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="w-14 h-14 rounded-2xl" />
              <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
              <Skeleton className="h-4 w-14" />
            </div>
          ))}
        </div>
      ) : error && allFiles.length === 0 ? (
        <div className="glass rounded-[1.75rem] p-10 text-center space-y-3">
          <p className="text-destructive font-semibold">{error}</p>
          <Button variant="outline" onClick={load}>Try Again</Button>
        </div>
      ) : files.length === 0 ? (
        <div className="glass rounded-[1.75rem] p-10 flex flex-col items-center text-center gap-2">
          <Inbox className="w-8 h-8 text-muted-foreground" />
          <p className="font-semibold text-foreground">No files in this category</p>
          <p className="text-sm text-muted-foreground">Nothing found here in your recent files.</p>
        </div>
      ) : category === 'duplicates' ? (
        <DuplicateGroups groups={dupGroups} onDeleted={(keys) => setAllFiles(prev => prev.filter(f => !keys.has(`${f.driveId}-${f.id}`)))} />
      ) : (
        <>
        {similar.length > 0 && <div className="space-y-3 mb-4"><p className="font-bold text-sm">✨ Similar photos (by AI tags)</p>
          <div className="flex gap-2 overflow-x-auto pb-1">{similar.map(g => (
            <button key={g.tag} onClick={() => setPreviewFile(g.files[0] as any)} className="shrink-0 text-left glass rounded-2xl p-2 w-28">
              <img src={driveThumbUrl(g.files[0].driveId, g.files[0].id, 300)} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-20 object-cover rounded-xl" />
              <span className="block text-xs font-bold mt-1.5 truncate">{g.tag}</span><span className="text-[11px] text-muted-foreground">{g.files.length} photos</span>
            </button>))}</div></div>}
        <div className="glass rounded-[1.75rem] overflow-hidden shadow-sm">
          <div className="divide-y divide-border/50">
            {files.slice(0, visible).map(f => renderRow(f, false))}
          </div>
          {visible < files.length && <button className="w-full py-4 text-sm font-semibold text-primary" onClick={() => setVisible(v => v + 60)}>Show more ({files.length - visible} remaining)</button>}
        </div>
        </>
      )}

      <FileActionModal isOpen={!!actionFile} onClose={() => setActionFile(null)} file={actionFile} driveId={actionFile?.driveId || ''}
        onPreview={() => actionFile && handleFileClick(actionFile)}
        onRename={async (fileId, newName) => {
          const res = await fetch(`/api/drives/${actionFile?.driveId}/files/${fileId}/rename`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }), credentials: 'include' });
          if (!res.ok) { toast('Rename failed. Please try again.', 'error'); return; }
          setAllFiles(prev => prev.map(f => f.id === fileId && f.driveId === actionFile?.driveId ? { ...f, name: newName } : f));
          toast('Renamed.');
        }}
        onDelete={async (fileId) => {
          const res = await fetch(`/api/drives/${actionFile?.driveId}/files/${fileId}`, { method: 'DELETE', credentials: 'include' });
          if (!res.ok) { toast('Delete failed. Please try again.', 'error'); return; }
          setAllFiles(prev => prev.filter(f => !(f.id === fileId && f.driveId === actionFile?.driveId)));
          toast('Moved to trash. Restore it within 30 days.');
        }} />
      <FilePreviewModal file={previewFile} files={files.filter((f:any) => f.mimeType?.includes('image') || f.mimeType?.includes('video'))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
