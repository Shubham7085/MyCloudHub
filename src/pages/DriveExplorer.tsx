import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { startDriveConnect } from '../lib/driveConnect';
import { applyFileFilters, defaultFilters, FileFilterState } from '../lib/fileFilters';
import { FileFilterBar } from '../components/dashboard/FileFilterBar';
import { promptDialog, toast, confirmDialog } from '../store/toastStore';
import { downloadWithNotification } from '../lib/download';
import { usePrefsStore } from '../store/prefsStore';
import { useParams, useLocation, Link, useNavigate } from 'react-router-dom';
import { BackButton } from '../components/ui/BackButton';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useUploadStore } from '../store/uploadStore';
import { useDropzone } from 'react-dropzone';
import { ChevronRight, Folder, LayoutGrid, List as ListIcon, HardDrive, ArrowUpDown, MoreVertical, Upload } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { useDriveStore } from '../store/driveStore';

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime: string;
  iconLink?: string;
  thumbnailLink?: string;
  owners?: { displayName: string; photoLink?: string }[];
  webViewLink?: string;
}

interface Breadcrumb {
  id: string;
  name: string;
}

import { FileActionModal } from '../components/dashboard/FileActionModal';
import { formatSize, formatDate, getFileIcon, isFolder, directThumbUrl, isPreviewableFile, countLabel } from '../lib/fileUtils';
import { haptic } from '../lib/haptics';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { FileListItem } from '../components/dashboard/FileListItem';

export function DriveExplorer() {
  const { id: driveId } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { drives, fetchDrives, isLoading: drivesLoading, error: drivesError } = useDriveStore();
  
  const drive = drives.find(d => d.id === driveId);

  const [files, setFiles] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  
  // Dashboard can deep-link straight into a folder or a pre-filtered view
  // (e.g. tapping "Videos" in Storage Breakdown) by passing router state.
  const navState = location.state as { initialFolder?: Breadcrumb; initialFilter?: 'all' | 'images' | 'videos' | 'documents' | 'audio' | 'archives' | 'other' } | null;
  const [folderStack, setFolderStack] = useState<Breadcrumb[]>(
    navState?.initialFolder ? [{ id: 'root', name: 'My Drive' }, navState.initialFolder] : [{ id: 'root', name: 'My Drive' }]
  );
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false);
  
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => usePrefsStore.getState().viewMode);
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'size' | 'type'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filter, setFilter] = useState<'all' | 'images' | 'videos' | 'documents' | 'audio' | 'archives' | 'other'>(
    navState?.initialFilter || 'all'
  );

  const [selectedActionFile, setSelectedActionFile] = useState<DriveFile | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const folderInputRef = useRef<HTMLInputElement>(null);
  const toggleSelect = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [pressingId, setPressingId] = useState('');
  const gridTimer = useRef<any>(null); const gridLongFired = useRef(false);
  const [fileFilters, setFileFilters] = useState<FileFilterState>(defaultFilters);
  const displayFiles = useMemo(() => {
    const folders = files.filter(f => isFolder(f.mimeType));
    const rest = applyFileFilters(files.filter(f => !isFolder(f.mimeType)).map(f => ({ ...f, driveId: driveId || '' })), fileFilters);
    return [...(fileFilters.type === 'all' ? folders : []), ...rest];
  }, [files, fileFilters, driveId]);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);

  const currentFolder = folderStack[folderStack.length - 1];
  const parentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const h = () => fetchFiles(); window.addEventListener('mch-files-changed', h); return () => window.removeEventListener('mch-files-changed', h); });
  useEffect(() => {
    if (drives.length === 0) fetchDrives();
  }, [drives.length, fetchDrives]);

  // Selection belongs to one folder of one drive: clear it whenever the
  // user moves to another folder or drive (incl. browser Back), and reset
  // the folder stack when switching drives.
  useEffect(() => { setSelected(new Set()); }, [driveId, currentFolder.id]);
  const prevDriveRef = useRef(driveId);
  useEffect(() => {
    if (prevDriveRef.current !== driveId) {
      prevDriveRef.current = driveId;
      setFolderStack([{ id: 'root', name: 'My Drive' }]);
      setFiles([]); setError(null); setNextPageToken(null);
    }
  }, [driveId]);

  const handleRename = async (fileId: string, newName: string) => {
    try {
      const res = await fetch(`/api/drives/${driveId}/files/${fileId}/rename`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName }),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Rename failed');
      setFiles(prev => prev.map(f => f.id === fileId ? { ...f, name: newName } : f));
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (fileId: string) => {
    try {
      const res = await fetch(`/api/drives/${driveId}/files/${fileId}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Delete failed');
      setFiles(prev => prev.filter(f => f.id !== fileId));
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSeqRef = useRef(0);
  const fetchFiles = useCallback(async (pageToken?: string) => {
    if (!driveId) return;
    const seq = ++fetchSeqRef.current;
    
    try {
      if (!pageToken) setLoading(true);
      else setIsFetchingNextPage(true);
      
      const res = await fetch(`/api/drives/${driveId}/files?folderId=${currentFolder.id}&sortBy=${sortBy}&sortDir=${sortDir}&filter=${filter}${pageToken ? `&pageToken=${pageToken}` : ''}`, { credentials: 'include' });
      
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData.code === 'REAUTH_REQUIRED') setNeedsReauth(true);
        throw new Error(errData.error || 'Failed to fetch files');
      }
      setNeedsReauth(false);
      
      const data = await res.json();
      if (fetchSeqRef.current !== seq) return; // folder/drive changed meanwhile
      
      if (pageToken) {
        setFiles(prev => [...prev, ...(data.files || [])]);
      } else {
        setFiles(data.files || []);
      }
      setNextPageToken(data.nextPageToken || null);
      setError(null);
    } catch (err: any) {
      if (fetchSeqRef.current === seq) setError(err.message || 'An error occurred');
    } finally {
      if (fetchSeqRef.current === seq) {
        setLoading(false);
        setIsFetchingNextPage(false);
      }
    }
  }, [driveId, currentFolder.id, sortBy, sortDir, filter]);

  useEffect(() => {
    fetchFiles();
  }, [fetchFiles]);

  const handleNavigateToFolder = (folderId: string, folderName: string) => {
    // Push a history entry so the phone/browser Back button steps
    // out of the folder instead of leaving the drive entirely.
    window.history.pushState({ ...(window.history.state || {}), mchFolder: folderId }, '');
    setFolderStack(prev => [...prev, { id: folderId, name: folderName }]);
  };

  // Browser/phone Back inside nested folders pops one folder level.
  const folderStackRef = useRef(folderStack);
  folderStackRef.current = folderStack;
  useEffect(() => {
    const onPop = () => {
      if (folderStackRef.current.length > 1) {
        setFolderStack(prev => prev.slice(0, -1));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleBack = () => {
    if (folderStack.length > 1) {
      // Go through history so the popstate handler pops the folder
      // and the history stack stays in sync.
      if ((window.history.state as any)?.mchFolder) window.history.back();
      else setFolderStack(prev => prev.slice(0, -1));
    } else {
      const idx = (window.history.state as { idx?: number } | null)?.idx;
      if (typeof idx === 'number' && idx > 0) navigate(-1);
      else navigate('/');
    }
  };

  const handleNavigateToBreadcrumb = (index: number) => {
    setFolderStack(prev => prev.slice(0, index + 1));
  };

  const handleSortChange = (newSort: 'name' | 'date' | 'size' | 'type') => {
    if (sortBy === newSort) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(newSort);
      setSortDir('asc');
    }
  };

  // Virtualizer setup
  const rowVirtualizer = useVirtualizer({
    count: displayFiles.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => viewMode === 'list' ? 88 : 200,
    overscan: 5,
  });

  // Infinite scroll
  useEffect(() => {
    const scrollElement = parentRef.current;
    if (!scrollElement) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = scrollElement;
      if (scrollHeight - scrollTop <= clientHeight * 1.5 && nextPageToken && !isFetchingNextPage && !loading) {
        fetchFiles(nextPageToken);
      }
    };

    scrollElement.addEventListener('scroll', handleScroll);
    return () => scrollElement.removeEventListener('scroll', handleScroll);
  }, [nextPageToken, isFetchingNextPage, loading, fetchFiles]);

  const handleFileClick = (file: DriveFile) => {
    if (selected.size > 0) { toggleSelect(file.id); return; }
    if (isFolder(file.mimeType)) {
      handleNavigateToFolder(file.id, file.name);
    } else if (isPreviewableFile(file.mimeType, file.name)) {
      setPreviewFile({ ...file, driveId });
    } else {
      window.open(file.webViewLink, '_blank');
    }
  };

  const uploadTasks = useUploadStore(s => s.tasks);
  const seenCompletedUploads = useRef<Set<string>>(new Set());

  // If an upload targeting the folder we're currently looking at finishes,
  // refresh the listing so the new file actually shows up without the user
  // having to leave and come back.
  useEffect(() => {
    const relevantlyCompleted = uploadTasks.filter(
      t => t.status === 'completed' && t.driveId === driveId && t.folderId === currentFolder.id && !seenCompletedUploads.current.has(t.id)
    );
    if (relevantlyCompleted.length > 0) {
      relevantlyCompleted.forEach(t => seenCompletedUploads.current.add(t.id));
      fetchFiles();
    }
  }, [uploadTasks, driveId, currentFolder.id, fetchFiles]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (!driveId) return;
    useUploadStore.getState().addTasks(acceptedFiles, driveId, currentFolder.id);
  }, [driveId, currentFolder.id]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, noClick: true, maxFiles: 1000, disabled: false } as any);

  if (!drive) {
    // Drives finished loading and this id is not one of them (bad/old link,
    // disconnected drive): show an error with a way back instead of an
    // endless "Loading drive information...".
    if (!drivesLoading) {
      return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center gap-3">
          <HardDrive className="w-14 h-14 text-muted-foreground/40" />
          <p className="font-bold text-foreground">Drive not found</p>
          <p className="text-sm text-muted-foreground max-w-sm">
            {drivesError || 'This drive link is invalid, or the drive was disconnected from your account.'}
          </p>
          <div className="flex gap-2 mt-2">
            <Button variant="outline" onClick={() => fetchDrives()}>Try again</Button>
            <Button onClick={() => navigate('/')}>Back to dashboard</Button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-muted-foreground">Loading drive information...</div>
      </div>
    );
  }

  return (
    <div {...getRootProps()} className="h-full min-h-0 w-full min-w-0 flex flex-col max-w-7xl mx-auto px-0 py-1 md:p-2 lg:p-4 relative">
      <input {...getInputProps()} />
      {isDragActive && (
        <div className="absolute inset-0 z-50 bg-primary/10 backdrop-blur-sm border-2 border-primary border-dashed rounded-xl flex items-center justify-center">
          <div className="bg-background/90 p-8 rounded-2xl shadow-2xl flex flex-col items-center">
            <Upload className="w-12 h-12 text-primary mb-4 animate-bounce" />
            <h2 className="text-2xl font-bold">Drop files here</h2>
            <p className="text-muted-foreground mt-2">Upload to {currentFolder.name}</p>
          </div>
        </div>
      )}
      {/* Header & Controls */}
      <div className="flex w-full min-w-0 flex-col md:flex-row md:items-center justify-between gap-4 mb-5 relative z-10">
        <div className="min-w-0 w-full md:w-auto">
          <div className="mb-3"><BackButton onBack={handleBack} /></div>
          <div className="flex max-w-full items-center text-sm text-muted-foreground mb-2 overflow-x-auto whitespace-nowrap scrollbar-hide">
            <Link to="/" className="hover:text-foreground transition-colors flex items-center gap-1.5">
              <HardDrive className="w-4 h-4" />
              Drives
            </Link>
            <ChevronRight className="w-4 h-4 mx-1 flex-shrink-0" />
            <span className="flex min-w-0 items-center gap-2 text-foreground font-medium mr-1 border-r border-border pr-2 py-0.5">
              <Avatar src={drive.avatar_url} fallback={drive.name.charAt(0)} className="w-5 h-5" />
              <span className="max-w-[42vw] truncate sm:max-w-[220px]">{drive.email}</span>
            </span>
            
            {folderStack.map((folder, index) => (
              <div key={folder.id} className="flex items-center">
                <button 
                  onClick={() => handleNavigateToBreadcrumb(index)}
                  className={`hover:text-foreground transition-colors truncate max-w-[150px] ${index === folderStack.length - 1 ? 'text-foreground font-medium' : ''}`}
                >
                  {folder.name}
                </button>
                {index < folderStack.length - 1 && (
                  <ChevronRight className="w-4 h-4 mx-1 flex-shrink-0" />
                )}
              </div>
            ))}
          </div>
          <h1 className="max-w-full text-2xl font-bold text-foreground truncate">{currentFolder.name}</h1>
        </div>

        <div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:gap-3">
          {/* Filters */}
          <div className="hidden lg:flex bg-muted/50 rounded-lg p-1 border border-border/50">
            {(['all', 'images', 'videos', 'documents', 'audio', 'archives', 'other'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${filter === f ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto md:flex-nowrap">
            <Button size="sm" variant="outline" className="min-w-[7.5rem] flex-1 justify-center gap-2 whitespace-nowrap md:flex-none" onClick={async () => {
              const name = await promptDialog('New folder', 'Folder name');
              if (name) {
                fetch(`/api/drives/${driveId}/folders`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ name, parentId: currentFolder.id }),
                  credentials: 'include'
                }).then(res => res.json()).then(data => {
                  if (data.success) {
                    setFiles(prev => [data.folder, ...prev]);
                  }
                });
              }
            }}>
              <Folder className="w-4 h-4" />
              New Folder
            </Button>
            <div className="contents">
              <input 
                ref={fileInputRef}
                type="file" 
                className="hidden" 
                multiple
                onChange={(e) => {
                  useUploadStore.getState().addTasks(Array.from(e.target.files || []) as File[], driveId!, currentFolder.id);
                  e.target.value = '';
                }}
              />
              <Button size="sm" variant="default" className="min-w-[6.5rem] flex-1 justify-center gap-2 whitespace-nowrap md:flex-none" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-4 h-4" />
                Upload
              </Button>
              <input ref={folderInputRef} type="file" className="hidden" multiple
                {...({ webkitdirectory: '', directory: '' } as any)}
                onChange={async (e) => {
                  const picked = Array.from(e.target.files || []) as File[]; e.target.value = '';
                  if (!picked.length || !driveId) return;
                  toast(`Uploading folder: ${picked.length} files. Folder structure is recreated in Drive.`, 'info');
                  const folderIds = new Map<string,string>([['', currentFolder.id]]);
                  const ensureFolder = async (path: string): Promise<string> => {
                    if (folderIds.has(path)) return folderIds.get(path)!;
                    const parts = path.split('/'); const parent = await ensureFolder(parts.slice(0,-1).join('/'));
                    const r = await fetch(`/api/drives/${driveId}/folders`, { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({ name: parts[parts.length-1], parentId: parent }) });
                    const d = await r.json().catch(()=>({})); const id = d.folder?.id || parent; folderIds.set(path, id); return id;
                  };
                  for (const f of picked) {
                    const rel = (f as any).webkitRelativePath || f.name;
                    const dir = rel.split('/').slice(0,-1).join('/');
                    const dest = await ensureFolder(dir);
                    useUploadStore.getState().addTasks([f], driveId, dest);
                  }
                }} />
              <Button size="sm" variant="outline" className="min-w-[6.5rem] flex-1 justify-center gap-2 whitespace-nowrap md:flex-none" onClick={() => folderInputRef.current?.click()}>
                <Folder className="w-4 h-4" /> Folder
              </Button>
            </div>
            <div className="ml-auto flex shrink-0 items-center border border-border/50 rounded-lg p-1 bg-muted/50 md:ml-0">
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => { setViewMode('grid'); usePrefsStore.getState().setPrefs({ viewMode: 'grid' }); }} 
                className={`tap44 h-9 w-9 p-0 ${viewMode === 'grid' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <LayoutGrid className="w-4 h-4" />
              </Button>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => { setViewMode('list'); usePrefsStore.getState().setPrefs({ viewMode: 'list' }); }}
                className={`tap44 h-9 w-9 p-0 ${viewMode === 'list' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <ListIcon className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="mb-2"><FileFilterBar value={fileFilters} onChange={setFileFilters} /></div>
      <div className="flex flex-wrap items-center gap-2 mb-3 pb-1">
        {([['name','Name'],['date','Date'],['size','Size']] as const).map(([k,label]) => (
          <button key={k} onClick={() => handleSortChange(k)}
            className={`tap44 shrink-0 flex items-center gap-1 px-3.5 h-10 rounded-full text-xs font-bold transition-all active:scale-95 ${sortBy === k ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-indigo-500/30' : 'glass text-muted-foreground'}`}>
            {label} {sortBy === k && <ArrowUpDown className="w-3 h-3" />}
          </button>
        ))}
        <span className="text-xs text-muted-foreground font-medium ml-1 shrink-0">{countLabel(displayFiles.length, 'item')}</span>
        <button onClick={() => { const all = selected.size === displayFiles.length; if (!all) haptic(15); setSelected(all ? new Set() : new Set(displayFiles.map(f=>f.id))); }}
          className="tap44 shrink-0 px-3.5 h-10 rounded-full text-xs font-bold glass text-muted-foreground active:scale-95 transition">
          {selected.size === displayFiles.length && displayFiles.length ? 'Clear all' : 'Select all'}
        </button>
        <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">Long-press a file to select</span>
      </div>
      {selected.size > 0 && (
        <div className="flex items-center gap-2 mb-3 overflow-x-auto pb-1">
          <span className="text-sm font-bold shrink-0">{selected.size} selected</span>
          <Button size="sm" variant="outline" onClick={async () => {
            for (const f of displayFiles.filter(x=>selected.has(x.id) && !isFolder(x.mimeType)))
              await downloadWithNotification(`/api/drives/${driveId}/files/${f.id}/download`, f.name, Number(f.size)||undefined);
          }}>Download</Button>
          <Button size="sm" variant="outline" onClick={async () => {
            await Promise.all([...selected].map(id => fetch(`/api/drives/${driveId}/files/${id}/star`, { method:'PATCH', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({ starred:true }) })));
            toast('Starred selected files.', 'success');
          }}>Star</Button>
          <Button size="sm" variant="destructive" onClick={async () => {
            if (!(await confirmDialog(`Move ${countLabel(selected.size, 'item')} to trash?`, 'You can restore them from Trash within 30 days.', 'Move to trash'))) return;
            const r = await fetch(`/api/drives/${driveId}/files/batch-delete`, { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({ fileIds: [...selected] }) });
            if (r.ok) { setFiles(prev => prev.filter(f => !selected.has(f.id))); setSelected(new Set()); haptic([12, 40, 12]); toast('Moved to trash. Restore within 30 days.', 'success'); }
            else toast('Delete failed. Please try again.', 'error');
          }}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Cancel</Button>
        </div>
      )}

      {/* Main Content Area */}
      <div ref={parentRef} className="flex-1 overflow-auto overflow-x-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-muted-foreground gap-4">
            <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p>Loading files...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-destructive text-center gap-2">
            <p className="font-semibold">Failed to load files</p>
            <p className="text-sm opacity-80">{error}</p>
            {needsReauth ? (
              <Button onClick={() => startDriveConnect(driveId, { onSuccess: () => { toast('Google Drive reconnected successfully.', 'success'); fetchDrives(); fetchFiles(); }, onError: (m) => toast(m, 'error') })} className="mt-4">Reconnect Google Drive</Button>
            ) : (
              <Button variant="outline" onClick={() => fetchFiles()} className="mt-4">Try Again</Button>
            )}
          </div>
        ) : displayFiles.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-muted-foreground text-center">
            <Folder className="w-16 h-16 mb-4 opacity-20" />
            <p className="font-medium text-foreground">This folder is empty</p>
            <p className="text-sm mt-1">Files uploaded to this folder will appear here.</p>
          </div>
        ) : (
          <div 
            className={viewMode === 'grid' 
              ? "grid w-full min-w-0 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4 px-0 pt-1 pb-4 content-start relative"
              : "relative w-full h-[64px]" /* Dummy height for relative container in list mode to let virtualizer work */
            }
            style={viewMode === 'list' ? { height: `${rowVirtualizer.getTotalSize()}px` } : {}}
          >
            {viewMode === 'list' ? (
              rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const file = displayFiles[virtualRow.index];
                return (
                  <div
                    key={file.id}
                    className="absolute top-0 left-0 w-full px-0"
                    style={{
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <FileListItem file={file} driveId={driveId} selected={selected.has(file.id)} selectMode={selected.size>0} onLongPress={() => { toggleSelect(file.id); }} onClick={() => handleFileClick(file)} onActions={() => setSelectedActionFile(file)} />
                  </div>
                );
              })
            ) : (
              displayFiles.map(file => (
                <div 
                  key={file.id}
                  className={`press-dip group relative flex min-w-0 flex-col glass rounded-[1.4rem] overflow-hidden cursor-pointer select-none ${pressingId === file.id ? 'is-pressing' : ''} ${selected.has(file.id) ? 'ring-2 ring-violet-500' : ''}`}
                  onClick={() => { if (gridLongFired.current) { gridLongFired.current = false; return; } handleFileClick(file); }}
                  onPointerDown={() => { setPressingId(file.id); gridLongFired.current = false; gridTimer.current = setTimeout(() => { gridLongFired.current = true; haptic(30); toggleSelect(file.id); }, 500); }}
                  onPointerUp={() => { setPressingId(''); clearTimeout(gridTimer.current); }}
                  onPointerLeave={() => { setPressingId(''); clearTimeout(gridTimer.current); }}
                  onPointerCancel={() => { setPressingId(''); clearTimeout(gridTimer.current); }}
                  onContextMenu={(e) => { e.preventDefault(); toggleSelect(file.id); }}
                >
                  {selected.size > 0 && <span className={`absolute z-10 m-2 w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs ${selected.has(file.id) ? 'bg-violet-600 border-violet-600 text-white' : 'border-white/70 bg-black/20 text-transparent'}`}>✓</span>}
                  <div className="relative aspect-[4/3] bg-muted/30 flex items-center justify-center overflow-hidden border-b border-border/30">
                    {(file.mimeType.includes('image') || file.mimeType.includes('video')) ? (
                      <img src={directThumbUrl({...file, driveId}, 400)} referrerPolicy="no-referrer" loading="lazy" onError={(e:any)=>{e.currentTarget.style.display='none';}} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    ) : (
                      <div className="transform group-hover:scale-110 transition-transform duration-300">
                        {getFileIcon(file.mimeType)}
                      </div>
                    )}
                    {isFolder(file.mimeType) && (
                      <div className="absolute top-2 left-2 bg-background/80 backdrop-blur rounded p-1">
                        <Folder className="w-4 h-4 text-blue-500 fill-blue-500/20" />
                      </div>
                    )}
                  </div>
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="font-bold text-[13px] leading-snug break-all line-clamp-2 text-foreground flex-1" title={file.name}>{file.name}</p>
                      <Button variant="ghost" size="icon" aria-label={`Actions for ${file.name}`} className="tap44 w-9 h-9 shrink-0 -mt-1.5 -mr-1.5 rounded-full" onClick={(e) => { e.stopPropagation(); setSelectedActionFile(file); }}>
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </div>
                    <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{formatDate(file.modifiedTime)}</span>
                      {!isFolder(file.mimeType) && <span>{formatSize(file.size)}</span>}
                    </div>
                  </div>
                </div>
              ))
            )}
            
            {isFetchingNextPage && (
              <div className="col-span-full py-6 flex justify-center">
                <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              </div>
            )}
          </div>
        )}
      </div>
      <FileActionModal 
        isOpen={!!selectedActionFile}
        onClose={() => setSelectedActionFile(null)}
        file={selectedActionFile}
        driveId={driveId!}
        onPreview={() => selectedActionFile && handleFileClick(selectedActionFile)}
        onRename={handleRename}
        onDelete={handleDelete}
      />

      <FilePreviewModal file={previewFile} files={files.filter(f => isPreviewableFile(f.mimeType, f.name)).map(f => ({ ...f, driveId }))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
