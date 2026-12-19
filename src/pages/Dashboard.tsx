import { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { toast, promptDialog } from '../store/toastStore';
import { RecentFileItem } from '../components/dashboard/RecentFileItem';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { FileActionModal } from '../components/dashboard/FileActionModal';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { Upload, Plus, FolderPlus, ArrowUpRight, Inbox, Folder, DownloadCloud, Image as ImageIcon, Video, FileText, Music, FileUp, Copy, Cloud, ChevronRight } from 'lucide-react';
import { Tabs } from '../components/ui/Tabs';
import { motion } from 'motion/react';
import { useAuthStore, useIsViewer } from '../store/authStore';
import { useDriveStore } from '../store/driveStore';
import { useUploadStore } from '../store/uploadStore';
import { useNavigate } from 'react-router-dom';
import { getStorageCategory, getRecentFileType, isFolder, formatSize, StorageCategory, driveThumbUrl, directThumbUrl } from '../lib/fileUtils';
import { filterByCategory, findDuplicateGroups, SmartCategoryKey } from '../lib/smartFiles';
import { getBackupSettings } from '../lib/autoBackup';
import { Camera } from 'lucide-react';

const cachedDashboardFiles = (): DriveFile[] => { try { const d = JSON.parse(localStorage.getItem('mch-dashboard-cache') || '{}'); return Array.isArray(d.files) ? d.files : []; } catch { return []; } };

interface DriveFile {
  id: string; name: string; mimeType: string; size?: string; modifiedTime: string;
  thumbnailLink?: string; webViewLink?: string; driveName: string; driveId: string;
  owners?: { displayName?: string; photoLink?: string }[];
}
interface RootFolder { id: string; name: string; driveId: string; driveName: string; }

export function Dashboard() {
  const [activeTab, setActiveTab] = useState('all');
  const { user } = useAuthStore();
  const viewer = useIsViewer();
  const { drives, fetchDrives, isLoading: drivesLoading } = useDriveStore();
  const { tasks } = useUploadStore();
  const firstName = user?.name?.split(' ')[0] || 'User';
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recentFiles, setRecentFiles] = useState<DriveFile[]>(cachedDashboardFiles);
  const [filesLoading, setFilesLoading] = useState(cachedDashboardFiles().length === 0);
  const [initialLoaded, setInitialLoaded] = useState(cachedDashboardFiles().length > 0);
  const [backup, setBackup] = useState(getBackupSettings);
  useEffect(() => { const sync = () => setBackup(getBackupSettings()); window.addEventListener('mch-backup-settings', sync); return () => window.removeEventListener('mch-backup-settings', sync); }, []);
  const [rootFolders, setRootFolders] = useState<RootFolder[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [actionFile, setActionFile] = useState<DriveFile | null>(null);

  useEffect(() => { fetchDrives(); }, [fetchDrives]);

  const loadRecentFiles = useCallback(async () => {
    if (drives.length === 0) { setRecentFiles([]); if (!drivesLoading) { setFilesLoading(false); setInitialLoaded(true); } return; }
    if (recentFiles.length === 0) setFilesLoading(true);
    try {
      const res = await fetch(`/api/drives/all/all`, { credentials: 'include' });
      if (res.ok) { const data = await res.json(); setRecentFiles(data.files || []); try { localStorage.setItem('mch-dashboard-cache', JSON.stringify({ files: (data.files || []).slice(0, 2000), at: Date.now() })); } catch {} }
    } catch (err) { console.error('Failed to load recent files:', err); }
    finally { setFilesLoading(false); setInitialLoaded(true); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drives.length, drivesLoading]);
  useEffect(() => { loadRecentFiles(); }, [loadRecentFiles]);

  const loadRootFolders = useCallback(async () => {
    if (drives.length === 0) { setRootFolders([]); return; }
    setFoldersLoading(true);
    try {
      const results = await Promise.all(drives.map(async d => {
        const res = await fetch(`/api/drives/${d.id}/files?folderId=root&sortBy=name&sortDir=asc`, { credentials: 'include' });
        if (!res.ok) return [];
        const data = await res.json();
        const driveName = d.provider === 'google' ? 'Google Drive' : 'Cloud Drive';
        return (data.files || []).filter((f: any) => f.mimeType === 'application/vnd.google-apps.folder')
          .map((f: any) => ({ id: f.id, name: f.name, driveId: d.id, driveName }));
      }));
      setRootFolders(results.flat());
    } catch (err) { console.error('Failed to load folders:', err); }
    finally { setFoldersLoading(false); }
  }, [drives]);
  useEffect(() => { loadRootFolders(); }, [loadRootFolders]);

  const handleConnectDrive = () => {
    if (drives.length >= 20) { toast('Maximum of 20 accounts reached.', 'error'); return; }
    window.location.href = '/api/drives/google/connect';
  };
  const requireADrive = () => {
    if (drives.length === 0) { toast('Connect a drive first to do this.'); return null; }
    // Upload/new folder go to the drive with the most free space.
    return [...drives].sort((a, b) => ((b.total_space || 0) - (b.used_space || 0)) - ((a.total_space || 0) - (a.used_space || 0)))[0].id;
  };
  const handleNewFolder = async () => {
    const driveId = requireADrive(); if (!driveId) return;
    const name = await promptDialog('New folder', 'Folder name'); if (!name) return;
    fetch(`/api/drives/${driveId}/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parentId: 'root' }), credentials: 'include' })
      .then(res => res.json())
      .then(data => { if (data.success) navigate(`/drives/${driveId}`); else toast(data.error || 'Failed to create folder.', 'error'); })
      .catch(() => toast('Failed to create folder.', 'error'));
  };
  const handleUploadClick = () => { if (requireADrive()) fileInputRef.current?.click(); };
  const handleFilesSelected = (e: import('react').ChangeEvent<HTMLInputElement>) => {
    const driveId = requireADrive(); if (!driveId) return;
    useUploadStore.getState().addTasks(Array.from(e.target.files || []) as File[], driveId, 'root');
    e.target.value = '';
  };
  const handleRecentFileClick = (file: DriveFile) => {
    if (isFolder(file.mimeType)) { navigate(`/drives/${file.driveId}`, { state: { initialFolder: { id: file.id, name: file.name } } }); return; }
    if (file.mimeType.includes('image') || file.mimeType.includes('video')) setPreviewFile({ ...file, driveId: file.driveId });
    else if (file.webViewLink) window.open(file.webViewLink, '_blank');
  };
  // Categories are cross-drive: counts come from all drives' recent files,
  // so the opened view must list that same cross-drive set — not one
  // drive's root folder (which was usually the empty 5 TB drive).
  const handleCategoryClick = (categoryType: SmartCategoryKey) => {
    if (drives.length === 0) { toast('Connect a drive first to do this.'); return; }
    navigate(`/category/${categoryType}`);
  };

  const totalUsed = drives.reduce((a, d) => a + (d.used_space || 0), 0);
  const totalCapacity = drives.reduce((a, d) => a + (d.total_space || 0), 0);
  const usedPct = totalCapacity > 0 ? Math.min(100, (totalUsed / totalCapacity) * 100) : 0;
  const R = 84, CIRC = 2 * Math.PI * R;

  const categories = useMemo(() => {
    const files = recentFiles.filter(f => !isFolder(f.mimeType));
    const stat = (list: DriveFile[]) => ({ count: list.length, size: list.reduce((a, f) => a + (f.size ? parseInt(f.size, 10) : 0), 0) });
    const byCat = (c: StorageCategory) => stat(files.filter(f => getStorageCategory(f.mimeType) === c));
    const dupFiles = findDuplicateGroups(recentFiles as any).flatMap(g => g.files) as DriveFile[];
    return [
      { key: 'images', label: 'Photos', icon: ImageIcon, grad: 'from-rose-400 to-pink-500', ...byCat('images'), onClick: () => handleCategoryClick('images') },
      { key: 'videos', label: 'Videos', icon: Video, grad: 'from-violet-400 to-purple-600', ...byCat('videos'), onClick: () => handleCategoryClick('videos') },
      { key: 'documents', label: 'Documents', icon: FileText, grad: 'from-sky-400 to-blue-600', ...byCat('documents'), onClick: () => handleCategoryClick('documents') },
      { key: 'audio', label: 'Audio', icon: Music, grad: 'from-emerald-400 to-teal-500', ...byCat('audio'), onClick: () => handleCategoryClick('audio') },
      { key: 'large', label: 'Large Files', icon: FileUp, grad: 'from-amber-400 to-orange-500', ...stat(filterByCategory(recentFiles as any, 'large') as DriveFile[]), onClick: () => handleCategoryClick('large') },
      { key: 'dup', label: 'Duplicates', icon: Copy, grad: 'from-indigo-400 to-violet-500', ...stat(dupFiles), badge: dupFiles.length, onClick: () => handleCategoryClick('duplicates') },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentFiles, drives]);

  const breakdown = useMemo(() => {
    const get = (k: string) => categories.find(c => c.key === k)?.size || 0;
    const media = get('images') + get('videos'), docs = get('documents');
    const categorized = categories.filter(c => ['images','videos','documents','audio'].includes(c.key)).reduce((a,c)=>a+c.size,0);
    return [
      { label: 'Media', size: media, dot: 'bg-blue-600' },
      { label: 'Docs', size: docs, dot: 'bg-violet-500' },
      { label: 'Others', size: Math.max(0, categorized - media - docs), dot: 'bg-sky-300' },
    ];
  }, [categories]);
  // Bars show each category's true share of the categorized total
  // (Photos+Videos+Documents+Audio), not relative to the largest
  // category — otherwise Photos always looked "full" at 206 MB.
  const categorizedTotal = categories.filter(c => ['images','videos','documents','audio'].includes(c.key)).reduce((a,c)=>a+c.size,0);
  const sharePct = (size: number) => categorizedTotal > 0 ? Math.min(100, (size / categorizedTotal) * 100) : 0;
  const totalFiles = recentFiles.filter(f => !isFolder(f.mimeType)).length;
  const latestFile = recentFiles.reduce<string | null>((acc, f) => (!acc || f.modifiedTime > acc ? f.modifiedTime : acc), null);
  const latestLabel = latestFile ? new Date(latestFile).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null;
  const completedUploads = tasks.filter(t => t.status === 'completed');
  // Never flash stale empty state (0 files / connect-drive) before first load.
  if ((!initialLoaded && recentFiles.length === 0) || (filesLoading && recentFiles.length === 0) || (drivesLoading && drives.length === 0 && recentFiles.length === 0)) {
    return (<div className="space-y-7 max-w-7xl mx-auto pb-4" aria-busy="true" aria-label="Loading your files">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,11.25rem)] gap-3"><div className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-8 w-36" /><Skeleton className="h-4 w-44" /></div><Skeleton className="h-24 rounded-[1.5rem]" /></div>
      <Skeleton className="h-11 w-72 rounded-full" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">{[0,1,2,3,4,5].map(i=><Skeleton key={i} className="h-24 rounded-[1.4rem]" />)}</div>
      <Skeleton className="h-48 rounded-[1.75rem]" /><Skeleton className="h-64 rounded-[1.75rem]" />
    </div>);
  }

  return (
    <div className="space-y-7 max-w-7xl mx-auto pb-4 overflow-x-hidden">
      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFilesSelected} />

      {/* Hero — Design 1: large ring top center */}
      <section className="relative">
        <div className="absolute -top-10 right-0 w-72 h-72 bg-gradient-to-br from-blue-300/40 to-violet-300/40 rounded-full blur-3xl pointer-events-none" />
        <div className={`relative grid ${viewer ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_minmax(0,11.25rem)] sm:grid-cols-[minmax(0,1fr)_minmax(0,13.5rem)]'} items-start gap-2 sm:gap-3 w-full max-w-full`}>
          <div className="min-w-0 max-w-full overflow-hidden">
            <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-sm text-muted-foreground font-medium">Welcome <span className="align-middle">👋</span></motion.p>
            <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="text-[22px] leading-tight sm:text-4xl font-extrabold tracking-tight text-foreground break-words">{firstName}</motion.h1>
            <p className="text-[12px] sm:text-sm text-muted-foreground mt-1 font-medium">{viewer ? 'Read-only viewer — you can only view photos and videos.' : drives.length > 0 ? 'Your files are safe and synced.' : 'Connect a drive to get started.'}</p>
            {drives.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="glass rounded-full px-2 py-0.5 text-[10px] font-bold text-foreground/80 whitespace-nowrap">{totalFiles.toLocaleString('en-IN')} files</span>
                <span className="glass rounded-full px-2 py-0.5 text-[10px] font-bold text-foreground/80 whitespace-nowrap">{drives.length} {drives.length === 1 ? 'drive' : 'drives'}</span>
                {latestLabel && <span className="glass rounded-full px-2 py-0.5 text-[10px] font-bold text-foreground/80 whitespace-nowrap">Updated {latestLabel}</span>}
              </div>
            )}
          </div>
          {!viewer && (<button onClick={() => navigate('/analytics')} className="flex items-center gap-2 glass-strong rounded-[1.5rem] px-2.5 py-2.5 text-left w-full min-w-0 max-w-full overflow-hidden active:scale-[0.98] transition-transform" aria-label="Storage details">
            <span className="relative w-10 h-10 sm:w-12 sm:h-12 shrink-0">
              <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#2563eb" /><stop offset="100%" stopColor="#7c3aed" /></linearGradient></defs><circle cx="100" cy="100" r={R} fill="none" strokeWidth="22" className="stroke-muted" /><circle cx="100" cy="100" r={R} fill="none" stroke="url(#ringGrad)" strokeWidth="22" strokeLinecap="round" strokeDasharray={CIRC} strokeDashoffset={CIRC - (CIRC * Math.max(usedPct, totalUsed > 0 ? 2 : 0)) / 100} /></svg>
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold text-foreground">{usedPct < 1 && usedPct > 0 ? usedPct.toFixed(2) : usedPct.toFixed(0)}%</span>
            </span>
            <span className="min-w-0 flex-1 overflow-hidden">
              <span className="block text-[12px] sm:text-[13px] font-extrabold text-foreground leading-tight whitespace-nowrap">{formatSize(totalUsed)} <span className="text-muted-foreground font-semibold">of {formatSize(totalCapacity)}</span></span>
              <span className="block text-[10px] sm:text-[11px] text-blue-600 font-bold mt-0.5 whitespace-nowrap">{formatSize(Math.max(0, totalCapacity - totalUsed))} free · {drives.length} drives</span>
              <span className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 max-w-full">{breakdown.map(b => <span key={b.label} className="flex items-center gap-1 text-[9px] leading-tight text-muted-foreground font-medium"><span className={`w-1.5 h-1.5 shrink-0 rounded-full ${b.dot}`} />{formatSize(b.size)} {b.label}</span>)}</span>
            </span>
          </button>)}
          {!viewer && (<div className="flex flex-wrap gap-2.5 w-full col-span-2">
            <Button onClick={handleUploadClick} className="gap-2 rounded-full px-5 h-11 shadow-lg shadow-indigo-500/25 bg-gradient-to-r from-blue-600 to-violet-600 hover:opacity-95 text-white border-0"><Upload className="w-4 h-4" /> Upload</Button>
            <Button variant="secondary" onClick={handleNewFolder} className="gap-2 rounded-full px-4 h-11 glass shadow-sm"><FolderPlus className="w-4 h-4 text-blue-600" /> New Folder</Button>
            <Button variant="outline" onClick={handleConnectDrive} className="gap-2 rounded-full px-4 h-11 glass shadow-sm"><Plus className="w-4 h-4" /> Connect Drive</Button>
            <Button variant="outline" onClick={() => navigate('/profile#auto-backup')} className="gap-2 rounded-full px-4 h-11 glass shadow-sm"><Camera className="w-4 h-4 text-blue-600" /> Auto Backup {backup.enabled ? '· On' : ''}</Button>
          </div>)}
        </div>

      </section>

      {/* Auto backup — quick access from home (owners only) */}
      {!viewer && (<button onClick={() => navigate('/profile#auto-backup')} className="w-full glass rounded-[1.5rem] p-4 flex items-center gap-3.5 text-left active:scale-[0.99] transition-transform" aria-label="Auto photo backup settings">
        <span className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25"><Camera className="w-5 h-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-foreground">Auto photo backup {backup.enabled ? <span className="text-emerald-600">· On</span> : <span className="text-muted-foreground">· Off</span>}</span>
          <span className="block text-[11px] text-muted-foreground font-medium mt-0.5 truncate">{backup.enabled ? `${backup.backedCount} backed up${backup.folderName ? ` from ${backup.folderName}` : ''} — runs while the app is open` : 'Back up new photos to Drive automatically while the app is open'}</span>
        </span>
        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>)}

      {/* Smart Categories */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">Smart Categories</h2>
          <button onClick={() => navigate('/files')} className="text-sm font-semibold text-blue-600 flex items-center gap-1">See all <ArrowUpRight className="w-3.5 h-3.5" /></button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
          {(viewer ? categories.filter(c => ['images', 'videos'].includes(c.key)) : categories).map((c, i) => (
            <motion.button key={c.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, type: 'spring', stiffness: 300, damping: 26 }} onClick={c.onClick}
              className="relative text-left glass rounded-[1.4rem] p-3 sm:p-4 hover:-translate-y-0.5 active:scale-[0.97] transition-all group">
              <div className="flex items-center gap-2.5">
                <div className={`relative w-9 h-9 sm:w-12 sm:h-12 shrink-0 rounded-2xl bg-gradient-to-br ${c.grad} shadow-md shadow-black/10 flex items-center justify-center text-white group-hover:scale-105 transition-transform`}>
                  <c.icon className="w-6 h-6" strokeWidth={1.9} />
                  {!!c.badge && <span className="absolute -top-1.5 -right-1.5 bg-orange-500 text-white text-[11px] font-bold rounded-full min-w-6 h-6 px-1 flex items-center justify-center shadow">{c.badge}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] sm:text-sm font-extrabold text-foreground leading-tight break-words">{c.label}</p>
                  <p className="text-[11px] text-muted-foreground font-medium mt-0.5">{c.count.toLocaleString('en-IN')} files · {formatSize(c.size)}</p>
                </div>
                <ChevronRight className="w-3.5 h-4 text-muted-foreground shrink-0 hidden min-[400px]:block" />
              </div>
              <div className="mt-3.5 h-1.5 rounded-full bg-muted overflow-hidden">
                <div className={`h-full rounded-full bg-gradient-to-r ${c.grad} transition-all duration-700`} style={{ width: `${sharePct(c.size)}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] font-semibold text-muted-foreground">{categorizedTotal > 0 ? `${sharePct(c.size) >= 1 ? Math.round(sharePct(c.size)) : sharePct(c.size).toFixed(1)}% of categorized size` : 'No categorized files yet'}</p>
            </motion.button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground mt-3">Counts based on your most recently modified files across connected drives.</p>
      </section>

      {/* Connected Drives */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">{viewer ? 'Shared with you' : 'Connected Drives'}</h2>
          {!viewer && <button onClick={() => navigate('/drives')} className="text-sm font-semibold text-blue-600 flex items-center gap-1">Manage <ArrowUpRight className="w-3.5 h-3.5" /></button>}
        </div>
        <div className="glass rounded-[1.75rem] divide-y divide-white/40 dark:divide-white/10 overflow-hidden">
          {drives.map(drive => {
            const pct = drive.total_space > 0 ? Math.min(100, (drive.used_space / drive.total_space) * 100) : 0;
            return (
              <button key={drive.id} onClick={() => navigate(`/drives/${drive.id}`)} className="w-full flex items-center gap-3.5 px-4 sm:px-5 py-4 text-left hover:bg-muted/40 active:bg-muted/60 transition-colors">
                <span className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-blue-50 to-violet-50 dark:from-blue-500/10 dark:to-violet-500/10 flex items-center justify-center">
                  <svg viewBox="0 0 87.3 78" className="w-6 h-6"><path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/><path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/><path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l3.85-6.65c.8-1.4 1.2-2.95 1.2-4.5h-27.5l13.75 23.8c1.35-.8 2.5-1.9 3.3-3.3z" fill="#ea4335"/><path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/><path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/><path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 13.75 23.8h27.5c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2"><span className="text-sm font-extrabold text-foreground">{drive.provider === 'google' ? 'Google Drive' : 'Cloud Drive'}</span><span className="text-[11px] text-muted-foreground truncate">{drive.email}</span>{pct >= 90 && <span className="shrink-0 text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full">⚠ {Math.round(pct)}% full</span>}</span>
                  <span className="mt-1.5 block h-1.5 rounded-full bg-muted overflow-hidden"><span className={`block h-full rounded-full ${pct >= 90 ? 'bg-gradient-to-r from-amber-500 to-red-500' : 'bg-gradient-to-r from-blue-600 to-violet-600'}`} style={{ width: `${Math.max(pct, drive.used_space > 0 ? 1.5 : 0)}%` }} /></span>
                  <span className="mt-1 block text-[11px] font-medium text-muted-foreground">{formatSize(drive.used_space)} of {formatSize(drive.total_space)} · <span className="text-emerald-600 font-bold">{formatSize(Math.max(0, drive.total_space - drive.used_space))} free</span></span>
                </span>
                <ChevronRight className="w-3.5 h-4 text-muted-foreground shrink-0 hidden min-[400px]:block" />
              </button>
            );
          })}
          {!viewer && drives.length < 5 && (
            <button onClick={handleConnectDrive} className="w-full flex items-center gap-3.5 px-4 sm:px-5 py-4 text-left hover:bg-muted/40 transition-colors">
              <span className="w-11 h-11 shrink-0 rounded-2xl border-2 border-dashed border-border flex items-center justify-center"><Plus className="w-5 h-5 text-indigo-600" /></span>
              <span><span className="block text-sm font-extrabold text-foreground">Connect Drive</span><span className="block text-[11px] text-muted-foreground">Add Google Drive, OneDrive, or Dropbox</span></span>
            </button>
          )}
        </div>
      </section>

      {/* Recent Files */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">Recent Files</h2>
          <div className="flex items-center gap-3">
            {!viewer && <Tabs tabs={[{ id: 'all', label: 'All Files' }, { id: 'uploads', label: 'Uploads' }, { id: 'downloads', label: 'Downloads' }]} activeTab={activeTab} onChange={setActiveTab} />}
            <button onClick={() => navigate('/recent')} className="text-sm font-semibold text-blue-600 hidden sm:flex items-center gap-1 shrink-0">View all <ArrowUpRight className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        <div className="glass rounded-[1.75rem] overflow-hidden">
          {activeTab === 'all' && (filesLoading ? (
            <div className="p-4 space-y-3">{[0,1,2,3].map(i => <div key={i} className="flex items-center gap-4"><Skeleton className="w-14 h-14 rounded-2xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div><Skeleton className="h-4 w-14" /></div>)}</div>
          ) : recentFiles.length === 0 ? (
            <div className="p-10 flex flex-col items-center text-center gap-2"><Inbox className="w-6 h-6 text-muted-foreground" /><p className="text-sm text-muted-foreground">{drives.length === 0 ? 'Connect a drive to see recent files here.' : 'No files yet.'}</p></div>
          ) : (
            <div className="divide-y divide-border/50">
              {recentFiles.filter(f => !viewer || f.mimeType.includes('image') || f.mimeType.includes('video')).slice(0, 8).map(file => (
                <RecentFileItem key={`${file.driveId}-${file.id}`} name={file.name} size={file.size ? parseInt(file.size, 10) : 0}
                  modifiedAt={new Date(file.modifiedTime)} type={getRecentFileType(file.mimeType)} driveName={file.driveName}
                  thumbnailUrl={directThumbUrl(file, 300)} onClick={() => handleRecentFileClick(file)} onActions={() => setActionFile(file)} />
              ))}
            </div>
          ))}
          {activeTab === 'uploads' && (completedUploads.length === 0 ? (
            <div className="p-10 flex flex-col items-center text-center gap-2"><Upload className="w-6 h-6 text-muted-foreground" /><p className="text-sm text-muted-foreground">No uploads yet this session.</p></div>
          ) : (
            <div className="divide-y divide-border/50">{completedUploads.slice().reverse().map(task => (
              <RecentFileItem key={task.id} name={task.file.name} size={task.totalBytes} modifiedAt={new Date(task.startTime || Date.now())}
                type={getRecentFileType(task.file.type)} driveName={drives.find(d => d.id === task.driveId)?.email || 'Your drive'} />
            ))}</div>
          ))}
          {activeTab === 'downloads' && (
            <div className="p-10 flex flex-col items-center text-center gap-2"><DownloadCloud className="w-6 h-6 text-muted-foreground" /><p className="text-sm text-muted-foreground">Downloads aren't tracked yet in this version.</p></div>
          )}
        </div>
      </section>

      {/* Folders */}
      {drives.length > 0 && (
        <section>
          <h2 className="text-xl font-extrabold tracking-tight text-foreground mb-4">Folders</h2>
          {foldersLoading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0,1,2,3].map(i => <Skeleton key={i} className="h-[72px] rounded-3xl" />)}</div>
          ) : rootFolders.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground glass rounded-3xl border-dashed">{viewer ? 'No folders shared yet.' : 'No folders yet — create one with "New Folder" above.'}</div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {rootFolders.map(folder => (
                <button key={`${folder.driveId}-${folder.id}`} onClick={() => navigate(`/drives/${folder.driveId}`, { state: { initialFolder: { id: folder.id, name: folder.name } } })}
                  className="flex items-center gap-3 p-4 rounded-3xl glass hover:-translate-y-0.5 active:scale-[0.98] transition-all text-left">
                  <div className="p-2.5 rounded-2xl bg-blue-500/10 shrink-0"><Folder className="w-5 h-5 text-blue-600" /></div>
                  <div className="min-w-0"><p className="text-sm font-bold text-foreground truncate">{folder.name}</p><p className="text-[11px] text-muted-foreground truncate">{folder.driveName}</p></div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <FileActionModal isOpen={!!actionFile} onClose={() => setActionFile(null)} file={actionFile} driveId={actionFile?.driveId || ''}
        onPreview={() => actionFile && handleRecentFileClick(actionFile)}
        onRename={async (fileId, newName) => {
          const res = await fetch(`/api/drives/${actionFile?.driveId}/files/${fileId}/rename`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }), credentials: 'include' });
          if (!res.ok) { toast('Rename failed. Please try again.', 'error'); return; }
          setRecentFiles(prev => prev.map(f => f.id === fileId && f.driveId === actionFile?.driveId ? { ...f, name: newName } : f));
          toast('Renamed.');
        }}
        onDelete={async (fileId) => {
          const res = await fetch(`/api/drives/${actionFile?.driveId}/files/${fileId}`, { method: 'DELETE', credentials: 'include' });
          if (!res.ok) { toast('Delete failed. Please try again.', 'error'); return; }
          setRecentFiles(prev => prev.filter(f => !(f.id === fileId && f.driveId === actionFile?.driveId)));
          toast('Moved to trash. Restore it within 30 days.');
        }} />
      <FilePreviewModal file={previewFile} files={recentFiles.filter(f => f.mimeType.includes('image') || f.mimeType.includes('video'))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
