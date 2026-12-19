import { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { RecentFileItem } from '../components/dashboard/RecentFileItem';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { Upload, Plus, FolderPlus, ArrowUpRight, Inbox, Folder, DownloadCloud, Image as ImageIcon, Video, FileText, Music, FileUp, Copy, Cloud, ChevronRight } from 'lucide-react';
import { Tabs } from '../components/ui/Tabs';
import { motion } from 'motion/react';
import { useAuthStore } from '../store/authStore';
import { useDriveStore } from '../store/driveStore';
import { useUploadStore } from '../store/uploadStore';
import { useNavigate } from 'react-router-dom';
import { getStorageCategory, getRecentFileType, isFolder, formatSize, StorageCategory } from '../lib/fileUtils';
import { filterByCategory, findDuplicateGroups, SmartCategoryKey } from '../lib/smartFiles';

interface DriveFile {
  id: string; name: string; mimeType: string; size?: string; modifiedTime: string;
  thumbnailLink?: string; webViewLink?: string; driveName: string; driveId: string;
  owners?: { displayName?: string; photoLink?: string }[];
}
interface RootFolder { id: string; name: string; driveId: string; driveName: string; }

export function Dashboard() {
  const [activeTab, setActiveTab] = useState('all');
  const { user } = useAuthStore();
  const { drives, fetchDrives } = useDriveStore();
  const { tasks } = useUploadStore();
  const firstName = user?.name?.split(' ')[0] || 'User';
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recentFiles, setRecentFiles] = useState<DriveFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [rootFolders, setRootFolders] = useState<RootFolder[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);

  useEffect(() => { fetchDrives(); }, [fetchDrives]);

  const loadRecentFiles = useCallback(async () => {
    if (drives.length === 0) { setRecentFiles([]); return; }
    setFilesLoading(true);
    try {
      const res = await fetch(`/api/drives/all/all`, { credentials: 'include' });
      if (res.ok) { const data = await res.json(); setRecentFiles(data.files || []); }
    } catch (err) { console.error('Failed to load recent files:', err); }
    finally { setFilesLoading(false); }
  }, [drives.length]);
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
    if (drives.length >= 5) { alert('Maximum of 5 accounts reached.'); return; }
    window.location.href = '/api/drives/google/connect';
  };
  const requireADrive = () => {
    if (drives.length === 0) { alert('Connect a drive first to do this.'); return null; }
    // Upload/new folder go to the drive with the most free space.
    return [...drives].sort((a, b) => ((b.total_space || 0) - (b.used_space || 0)) - ((a.total_space || 0) - (a.used_space || 0)))[0].id;
  };
  const handleNewFolder = () => {
    const driveId = requireADrive(); if (!driveId) return;
    const name = prompt('Enter folder name:'); if (!name) return;
    fetch(`/api/drives/${driveId}/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parentId: 'root' }), credentials: 'include' })
      .then(res => res.json())
      .then(data => { if (data.success) navigate(`/drives/${driveId}`); else alert(data.error || 'Failed to create folder.'); })
      .catch(() => alert('Failed to create folder.'));
  };
  const handleUploadClick = () => { if (requireADrive()) fileInputRef.current?.click(); };
  const handleFilesSelected = (e: import('react').ChangeEvent<HTMLInputElement>) => {
    const driveId = requireADrive(); if (!driveId) return;
    (Array.from(e.target.files || []) as File[]).forEach(file => useUploadStore.getState().addTask(file, driveId, 'root'));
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
    if (drives.length === 0) { alert('Connect a drive first to do this.'); return; }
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
      { label: 'Photos & Videos', size: media, dot: 'bg-blue-600' },
      { label: 'Documents', size: docs, dot: 'bg-violet-500' },
      { label: 'Others', size: Math.max(0, categorized - media - docs), dot: 'bg-sky-300' },
    ];
  }, [categories]);
  const maxCatSize = Math.max(1, ...categories.map(c => c.size));
  const completedUploads = tasks.filter(t => t.status === 'completed');

  return (
    <div className="space-y-7 max-w-7xl mx-auto pb-4">
      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFilesSelected} />

      {/* Hero — Design 1: large ring top center */}
      <section className="relative">
        <div className="absolute -top-10 right-0 w-72 h-72 bg-gradient-to-br from-blue-300/40 to-violet-300/40 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex flex-wrap items-end justify-between gap-4 mb-5">
          <div>
            <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-sm text-muted-foreground font-medium">Welcome <span className="align-middle">👋</span></motion.p>
            <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">{firstName}</motion.h1>
            <p className="text-sm text-muted-foreground mt-1 font-medium">{drives.length > 0 ? 'Your files are safe and synced.' : 'Connect a drive to get started.'}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={handleUploadClick} className="gap-2 rounded-full px-5 h-11 shadow-lg shadow-indigo-500/25 bg-gradient-to-r from-blue-600 to-violet-600 hover:opacity-95 text-white border-0"><Upload className="w-4 h-4" /> Upload</Button>
            <Button variant="secondary" onClick={handleNewFolder} className="gap-2 rounded-full px-4 h-11 bg-card shadow-sm"><FolderPlus className="w-4 h-4 text-blue-600" /> New Folder</Button>
            <Button variant="outline" onClick={handleConnectDrive} className="gap-2 rounded-full px-4 h-11 bg-card shadow-sm"><Plus className="w-4 h-4" /> Connect Drive</Button>
          </div>
        </div>

        <div className="relative bg-card/90 backdrop-blur rounded-[2rem] border border-border/60 shadow-xl shadow-indigo-100 dark:shadow-none px-5 pt-7 pb-5">
          <div className="relative w-[220px] h-[220px] mx-auto">
            <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
              <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#2563eb" /><stop offset="100%" stopColor="#7c3aed" /></linearGradient></defs>
              <circle cx="100" cy="100" r={R} fill="none" strokeWidth="14" className="stroke-muted" />
              <motion.circle cx="100" cy="100" r={R} fill="none" stroke="url(#ringGrad)" strokeWidth="14" strokeLinecap="round"
                strokeDasharray={CIRC} initial={{ strokeDashoffset: CIRC }} animate={{ strokeDashoffset: CIRC - (CIRC * Math.max(usedPct, totalUsed > 0 ? 1.5 : 0)) / 100 }} transition={{ duration: 1, ease: 'easeOut' }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <Cloud className="w-6 h-6 text-blue-500 mb-1" />
              <span className="text-4xl font-extrabold text-foreground leading-none">{usedPct < 1 && usedPct > 0 ? usedPct.toFixed(2) : usedPct.toFixed(0)}%</span>
              <span className="text-xs text-muted-foreground font-semibold mt-2">{formatSize(totalUsed)} of {formatSize(totalCapacity)}</span>
              <span className="text-[11px] text-blue-600 font-bold mt-1">{formatSize(Math.max(0, totalCapacity - totalUsed))} free · {drives.length} drive{drives.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div className="mt-5 pt-4 border-t border-border/50 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {breakdown.map(b => (
              <div key={b.label} className="flex items-center gap-2 text-xs">
                <span className={`w-2 h-2 rounded-full ${b.dot}`} />
                <span className="font-extrabold text-foreground">{formatSize(b.size)}</span>
                <span className="text-muted-foreground font-medium">{b.label}</span>
              </div>
            ))}
            <button onClick={() => navigate('/analytics')} className="text-xs font-bold text-blue-600 flex items-center gap-0.5 ml-auto">Manage <ChevronRight className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      </section>

      {/* Smart Categories */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">Smart Categories</h2>
          <button onClick={() => navigate('/files')} className="text-sm font-semibold text-blue-600 flex items-center gap-1">See all <ArrowUpRight className="w-3.5 h-3.5" /></button>
        </div>
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {categories.map((c, i) => (
            <motion.button key={c.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} onClick={c.onClick}
              className="relative text-left bg-card rounded-[1.6rem] border border-border/60 shadow-sm p-4 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98] transition-all group">
              <div className="flex items-center gap-3">
                <div className={`relative w-12 h-12 shrink-0 rounded-2xl bg-gradient-to-br ${c.grad} shadow-md shadow-black/10 flex items-center justify-center text-white group-hover:scale-105 transition-transform`}>
                  <c.icon className="w-6 h-6" strokeWidth={1.9} />
                  {!!c.badge && <span className="absolute -top-1.5 -right-1.5 bg-orange-500 text-white text-[11px] font-bold rounded-full min-w-6 h-6 px-1 flex items-center justify-center shadow">{c.badge}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-foreground leading-tight truncate">{c.label}</p>
                  <p className="text-[11px] text-muted-foreground font-medium mt-0.5">{c.count.toLocaleString()} files · {formatSize(c.size)}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </div>
              <div className="mt-3.5 h-1.5 rounded-full bg-muted overflow-hidden">
                <div className={`h-full rounded-full bg-gradient-to-r ${c.grad} transition-all duration-700`} style={{ width: `${c.size > 0 ? Math.max(4, (c.size / maxCatSize) * 100) : 0}%` }} />
              </div>
            </motion.button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground mt-3">Counts based on your most recently modified files across connected drives.</p>
      </section>

      {/* Connected Drives */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">Connected Drives</h2>
          <button onClick={() => navigate('/drives')} className="text-sm font-semibold text-blue-600 flex items-center gap-1">Manage <ArrowUpRight className="w-3.5 h-3.5" /></button>
        </div>
        <div className="bg-card rounded-[1.75rem] border border-border/60 shadow-sm divide-y divide-border/50 overflow-hidden">
          {drives.map(drive => {
            const pct = drive.total_space > 0 ? Math.min(100, (drive.used_space / drive.total_space) * 100) : 0;
            return (
              <button key={drive.id} onClick={() => navigate(`/drives/${drive.id}`)} className="w-full flex items-center gap-3.5 px-4 sm:px-5 py-4 text-left hover:bg-muted/40 active:bg-muted/60 transition-colors">
                <span className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-blue-50 to-violet-50 dark:from-blue-500/10 dark:to-violet-500/10 flex items-center justify-center">
                  <svg viewBox="0 0 87.3 78" className="w-6 h-6"><path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/><path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/><path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l3.85-6.65c.8-1.4 1.2-2.95 1.2-4.5h-27.5l13.75 23.8c1.35-.8 2.5-1.9 3.3-3.3z" fill="#ea4335"/><path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/><path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/><path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 13.75 23.8h27.5c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2"><span className="text-sm font-extrabold text-foreground">{drive.provider === 'google' ? 'Google Drive' : 'Cloud Drive'}</span><span className="text-[11px] text-muted-foreground truncate">{drive.email}</span></span>
                  <span className="mt-1.5 block h-1.5 rounded-full bg-muted overflow-hidden"><span className="block h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600" style={{ width: `${Math.max(pct, drive.used_space > 0 ? 1.5 : 0)}%` }} /></span>
                  <span className="mt-1 block text-[11px] font-medium text-muted-foreground">{formatSize(drive.used_space)} of {formatSize(drive.total_space)} · <span className="text-emerald-600 font-bold">{formatSize(Math.max(0, drive.total_space - drive.used_space))} free</span></span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            );
          })}
          {drives.length < 5 && (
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
            <Tabs tabs={[{ id: 'all', label: 'All Files' }, { id: 'uploads', label: 'Uploads' }, { id: 'downloads', label: 'Downloads' }]} activeTab={activeTab} onChange={setActiveTab} />
            <button onClick={() => navigate('/recent')} className="text-sm font-semibold text-blue-600 hidden sm:flex items-center gap-1 shrink-0">View all <ArrowUpRight className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        <div className="bg-card rounded-[1.75rem] border border-border/60 overflow-hidden shadow-sm">
          {activeTab === 'all' && (filesLoading ? (
            <div className="p-4 space-y-3">{[0,1,2,3].map(i => <div key={i} className="flex items-center gap-4"><Skeleton className="w-14 h-14 rounded-2xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div><Skeleton className="h-4 w-14" /></div>)}</div>
          ) : recentFiles.length === 0 ? (
            <div className="p-10 flex flex-col items-center text-center gap-2"><Inbox className="w-6 h-6 text-muted-foreground" /><p className="text-sm text-muted-foreground">{drives.length === 0 ? 'Connect a drive to see recent files here.' : 'No files yet.'}</p></div>
          ) : (
            <div className="divide-y divide-border/50">
              {recentFiles.slice(0, 8).map(file => (
                <RecentFileItem key={`${file.driveId}-${file.id}`} name={file.name} size={file.size ? parseInt(file.size, 10) : 0}
                  modifiedAt={new Date(file.modifiedTime)} type={getRecentFileType(file.mimeType)} driveName={file.driveName}
                  thumbnailUrl={file.thumbnailLink} onClick={() => handleRecentFileClick(file)} />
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
            <div className="p-6 text-center text-sm text-muted-foreground bg-card rounded-3xl border border-dashed border-border">No folders yet — create one with "New Folder" above.</div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {rootFolders.map(folder => (
                <button key={`${folder.driveId}-${folder.id}`} onClick={() => navigate(`/drives/${folder.driveId}`, { state: { initialFolder: { id: folder.id, name: folder.name } } })}
                  className="flex items-center gap-3 p-4 rounded-3xl border border-border/60 bg-card hover:shadow-md hover:-translate-y-0.5 transition-all text-left">
                  <div className="p-2.5 rounded-2xl bg-blue-500/10 shrink-0"><Folder className="w-5 h-5 text-blue-600" /></div>
                  <div className="min-w-0"><p className="text-sm font-bold text-foreground truncate">{folder.name}</p><p className="text-[11px] text-muted-foreground truncate">{folder.driveName}</p></div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
