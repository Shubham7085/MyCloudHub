import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { usePrefsStore } from '../store/prefsStore';
import { useNavigate } from 'react-router-dom';
import { useDriveStore } from '../store/driveStore';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Folder, File as FileIcon, ImageIcon, Video, Music, Archive, FileText, ArrowUpDown, MoreVertical, HardDrive, Trash2, Clock, Star, Users, LayoutGrid, List as ListIcon } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { formatSize, formatDate, getFileIcon, isFolder, driveThumbUrl } from '../lib/fileUtils';
import { FileActionModal } from '../components/dashboard/FileActionModal';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { BackButton } from '../components/ui/BackButton';
import { FileListItem } from '../components/dashboard/FileListItem';
import { AnimatePresence, motion } from 'motion/react';
import { X as CloseIcon } from 'lucide-react';

interface CrossDriveViewProps {
  mode: 'recent' | 'starred' | 'trash' | 'shared' | 'all';
}

export function CrossDriveView({ mode }: CrossDriveViewProps) {
  const { drives } = useDriveStore();
  const navigate = useNavigate();
  const [files, setFiles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [selectedActionFile, setSelectedActionFile] = useState<any | null>(null);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => usePrefsStore.getState().viewMode);
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'size'>('date');
  const sortedFiles = useMemo(() => [...files].sort((a, b) =>
    sortBy === 'name' ? String(a.name).localeCompare(String(b.name))
    : sortBy === 'size' ? (parseInt(b.size || '0', 10) - parseInt(a.size || '0', 10))
    : (new Date(b.modifiedTime || 0).getTime() - new Date(a.modifiedTime || 0).getTime())), [files, sortBy]);

  const fetchFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/drives/all/${mode}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch files');
      const data = await res.json();
      setFiles(data.files || []);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    fetchFiles();
  }, [fetchFiles]);

  const getTitle = () => {
    switch (mode) {
      case 'all': return { title: 'All Files', icon: <FileIcon className="w-6 h-6 mr-3 text-blue-500" /> };
      case 'recent': return { title: 'Recent', icon: <Clock className="w-6 h-6 mr-3 text-blue-500" /> };
      case 'starred': return { title: 'Starred', icon: <Star className="w-6 h-6 mr-3 text-amber-500" /> };
      case 'trash': return { title: 'Trash', icon: <Trash2 className="w-6 h-6 mr-3 text-destructive" /> };
      case 'shared': return { title: 'Shared with me', icon: <Users className="w-6 h-6 mr-3 text-emerald-500" /> };
    }
  };

  const { title, icon } = getTitle();

  const handleFileClick = (file: any) => {
    if (isFolder(file.mimeType)) {
      // This view is a flat, cross-drive list — it doesn't know how to drill
      // into a specific subfolder, so take the person into that drive's
      // explorer instead of bouncing them to drive.google.com directly.
      if (file.driveId) navigate(`/drives/${file.driveId}`, { state: { initialFolder: { id: file.id, name: file.name } } });
      return;
    }
    if (file.mimeType && (file.mimeType.includes('image') || file.mimeType.includes('video'))) {
      setPreviewFile({ ...file, driveId: file.driveId });
    } else if (file.webViewLink) {
      window.open(file.webViewLink, '_blank');
    }
  };

  const rowVirtualizer = useVirtualizer({
    count: sortedFiles.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 88,
    overscan: 5,
  });

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col max-w-7xl mx-auto p-4 md:p-6 lg:p-8">
      <div className="flex items-center gap-3 mb-6">
        <BackButton />
        {icon}
        <h1 className="text-2xl font-bold text-foreground">{title}</h1>
      </div>

      {/* Main Content Area */}
      <div className="flex items-center gap-2 mb-3">
        {([['name','Name'],['date','Date'],['size','Size']] as const).map(([k,label]) => (
          <button key={k} onClick={() => setSortBy(k)}
            className={`shrink-0 px-3.5 h-9 rounded-full text-xs font-bold transition-all active:scale-95 ${sortBy === k ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-indigo-500/30' : 'glass text-muted-foreground'}`}>{label}</button>
        ))}
        <span className="text-[11px] text-muted-foreground font-medium">{sortedFiles.length} items</span>
        <div className="ml-auto flex glass rounded-full p-1">
          <button aria-label="List view" onClick={() => { setViewMode('list'); usePrefsStore.getState().setPrefs({ viewMode: 'list' }); }} className={`w-8 h-8 rounded-full flex items-center justify-center ${viewMode === 'list' ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow' : 'text-muted-foreground'}`}><ListIcon className="w-4 h-4" /></button>
          <button aria-label="Grid view" onClick={() => { setViewMode('grid'); usePrefsStore.getState().setPrefs({ viewMode: 'grid' }); }} className={`w-8 h-8 rounded-full flex items-center justify-center ${viewMode === 'grid' ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow' : 'text-muted-foreground'}`}><LayoutGrid className="w-4 h-4" /></button>
        </div>
      </div>
      <div ref={parentRef} className="flex-1 overflow-auto overflow-x-hidden flex flex-col">
        <div className="flex-1 relative">
          {loading ? (
            <div className="flex flex-col items-center justify-center absolute inset-0 text-muted-foreground gap-4">
              <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <p>Loading files...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center absolute inset-0 text-destructive text-center gap-2">
              <p className="font-semibold">Failed to load files</p>
              <p className="text-sm opacity-80">{error}</p>
              <Button variant="outline" onClick={fetchFiles} className="mt-4">Try Again</Button>
            </div>
          ) : files.length === 0 ? (
            <div className="flex flex-col items-center justify-center absolute inset-0 text-muted-foreground text-center">
              <div className="w-16 h-16 mb-4 opacity-20 flex justify-center items-center">
                {getTitle().icon}
              </div>
              <p className="font-medium text-foreground">No files found</p>
            </div>
          ) : (
            viewMode === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 pb-4">
                {sortedFiles.map((file: any) => (
                  <div key={`${file.driveId}-${file.id}`} onClick={() => handleFileClick(file)} className="glass rounded-[1.4rem] overflow-hidden cursor-pointer active:scale-[0.98] transition-transform">
                    <div className="aspect-[4/3] bg-muted/30 flex items-center justify-center overflow-hidden">
                      {(file.mimeType?.includes('image') || file.mimeType?.includes('video')) ? (
                        <img src={driveThumbUrl(file.driveId, file.id, 400) || file.thumbnailLink} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e:any)=>{e.currentTarget.style.display='none';}} className="w-full h-full object-cover" />
                      ) : getFileIcon(file.mimeType)}
                    </div>
                    <div className="p-3">
                      <p className="text-[13px] font-bold leading-snug break-all line-clamp-2" title={file.name}>{file.name}</p>
                      <p className="text-[11px] text-muted-foreground mt-1">{formatSize(file.size)} · {formatDate(file.modifiedTime)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const file = sortedFiles[virtualRow.index];
                return (
                  <div key={`${file.driveId}-${file.id}`} className="absolute top-0 left-0 w-full px-1 py-1"
                    style={{ height: `${virtualRow.size}px`, transform: `translateY(${virtualRow.start}px)` }}>
                    <FileListItem file={file} onClick={() => handleFileClick(file)} onActions={() => setSelectedActionFile(file)} />
                  </div>
                );
              })}
            </div>
            ))}
        </div>
      </div>

      <FileActionModal 
        isOpen={!!selectedActionFile}
        onClose={() => setSelectedActionFile(null)}
        file={selectedActionFile}
        driveId={selectedActionFile?.driveId || ''}
        onRename={async () => {}} // Disabled for cross-drive view for simplicity
        onDelete={async () => {}} // Disabled for cross-drive view for simplicity
      />

      <FilePreviewModal file={previewFile} files={sortedFiles.filter((f:any) => f.mimeType?.includes('image') || f.mimeType?.includes('video'))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
