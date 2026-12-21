import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { usePrefsStore } from '../store/prefsStore';
import { useNavigate } from 'react-router-dom';
import { useDriveStore } from '../store/driveStore';
import { useVirtualizer } from '@tanstack/react-virtual';
import { File as FileIcon, MoreVertical, Trash2, Clock, Star, Users, LayoutGrid, List as ListIcon } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { formatSize, formatDate, getFileIcon, isFolder, directThumbUrl, isPreviewableFile, countLabel } from '../lib/fileUtils';
import { haptic } from '../lib/haptics';
import { FileActionModal } from '../components/dashboard/FileActionModal';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { BackButton } from '../components/ui/BackButton';
import { FileListItem } from '../components/dashboard/FileListItem';
import { applyFileFilters, defaultFilters, FileFilterState } from '../lib/fileFilters';
import { FileFilterBar } from '../components/dashboard/FileFilterBar';
import { toast, confirmDialog } from '../store/toastStore';
import { downloadWithNotification } from '../lib/download';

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
  const [filters, setFilters] = useState<FileFilterState>(defaultFilters);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pressingKey, setPressingKey] = useState('');
  const gridTimer = useRef<any>(null); const gridLongFired = useRef(false);
  const keyOf = (f: any) => `${f.driveId}-${f.id}`;
  const toggleSelect = (f: any) => setSelected(prev => { const n = new Set(prev); const k = keyOf(f); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const sortedFiles = useMemo(() => applyFileFilters(files, filters), [files, filters]);
  const selectedFiles = sortedFiles.filter((f: any) => selected.has(keyOf(f)));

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
    if (isPreviewableFile(file.mimeType, file.name)) {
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
    <div className="h-full min-h-0 w-full min-w-0 flex flex-col max-w-7xl mx-auto px-0 py-1 md:p-2 lg:p-4">
      <div className="flex items-center gap-3 mb-6">
        <BackButton />
        {icon}
        <h1 className="text-2xl font-bold text-foreground">{title}</h1>
        {mode === 'trash' && files.length > 0 && (
          <Button variant="destructive" size="sm" className="ml-auto rounded-full" onClick={async () => {
            if (!(await confirmDialog('Empty trash?', 'Every file in trash on all connected drives will be deleted permanently. This cannot be undone.', 'Empty trash'))) return;
            const driveIds = [...new Set(files.map((f: any) => f.driveId).filter(Boolean))];
            let ok = true;
            for (const dId of driveIds) {
              const r = await fetch(`/api/drives/${dId}/trash/empty`, { method: 'POST', credentials: 'include' });
              if (!r.ok) ok = false;
            }
            if (ok) { setFiles([]); haptic([12, 40, 12]); toast('Trash emptied.', 'success'); }
            else { toast('Some drives could not empty trash. Please try again.', 'error'); fetchFiles(); }
          }}>Empty trash</Button>
        )}
      </div>
      {mode === 'trash' && (
        <p className="text-sm text-muted-foreground -mt-3 mb-4 ml-1">Files stay in trash for 30 days, then Google deletes them permanently. Restore anything you still need.</p>
      )}

      {selected.size > 0 && (
        <div className="flex items-center gap-2 mb-3 overflow-x-auto pb-1">
          <span className="text-sm font-bold shrink-0">{selected.size} selected</span>
          <button onClick={() => { const all = selected.size === sortedFiles.length; if (!all) haptic(15); setSelected(all ? new Set() : new Set(sortedFiles.map((f: any) => keyOf(f)))); }}
            className="tap44 shrink-0 px-3.5 h-10 rounded-full text-xs font-bold glass text-muted-foreground active:scale-95 transition">
            {selected.size === sortedFiles.length && sortedFiles.length ? 'Clear all' : 'Select all'}
          </button>
          <Button size="sm" variant="outline" onClick={async () => {
            for (const f of selectedFiles.filter((x: any) => !isFolder(x.mimeType)))
              await downloadWithNotification(`/api/drives/${f.driveId}/files/${f.id}/download`, f.name, Number(f.size) || undefined);
          }}>Download</Button>
          {mode !== 'trash' && <Button size="sm" variant="outline" onClick={async () => {
            await Promise.all(selectedFiles.map((f: any) => fetch(`/api/drives/${f.driveId}/files/${f.id}/star`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ starred: true }) })));
            toast('Starred selected files.', 'success');
          }}>Star</Button>}
          <Button size="sm" variant="destructive" onClick={async () => {
            const label = mode === 'trash' ? 'Delete permanently' : 'Move to trash';
            if (!(await confirmDialog(mode === 'trash' ? `Permanently delete ${countLabel(selected.size, 'item')}?` : `Move ${countLabel(selected.size, 'item')} to trash?`,
              mode === 'trash' ? 'This cannot be undone.' : 'You can restore them from Trash within 30 days.', label))) return;
            let ok = true;
            if (mode === 'trash') {
              const rs = await Promise.all(selectedFiles.map((f: any) => fetch(`/api/drives/${f.driveId}/files/${f.id}?permanent=1`, { method: 'DELETE', credentials: 'include' })));
              ok = rs.every(r => r.ok);
            } else {
              const byDrive = new Map<string, string[]>();
              selectedFiles.forEach((f: any) => byDrive.set(f.driveId, [...(byDrive.get(f.driveId) || []), f.id]));
              for (const [dId, ids] of byDrive) {
                const r = await fetch(`/api/drives/${dId}/files/batch-delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ fileIds: ids }) });
                if (!r.ok) ok = false;
              }
            }
            if (ok) { setFiles(prev => prev.filter((f: any) => !selected.has(keyOf(f)))); setSelected(new Set()); haptic([12, 40, 12]); toast(mode === 'trash' ? 'Deleted permanently.' : 'Moved to trash. Restore within 30 days.', 'success'); }
            else toast('Delete failed. Please try again.', 'error');
          }}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Cancel</Button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex items-start gap-2 mb-3">
        <FileFilterBar value={filters} onChange={setFilters} drives={drives.map((d:any)=>({id:d.id,email:d.email,name:d.name}))} />
        <span className="text-xs text-muted-foreground font-medium mt-2.5">{countLabel(sortedFiles.length, 'item')}</span>
        <div className="ml-auto flex glass rounded-full p-1">
          <button aria-label="List view" onClick={() => { setViewMode('list'); usePrefsStore.getState().setPrefs({ viewMode: 'list' }); }} className={`tap44 w-9 h-9 rounded-full flex items-center justify-center ${viewMode === 'list' ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow' : 'text-muted-foreground'}`}><ListIcon className="w-4 h-4" /></button>
          <button aria-label="Grid view" onClick={() => { setViewMode('grid'); usePrefsStore.getState().setPrefs({ viewMode: 'grid' }); }} className={`tap44 w-9 h-9 rounded-full flex items-center justify-center ${viewMode === 'grid' ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow' : 'text-muted-foreground'}`}><LayoutGrid className="w-4 h-4" /></button>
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
                  <div key={`${file.driveId}-${file.id}`}
                    onClick={() => { if (gridLongFired.current) { gridLongFired.current = false; return; } if (selected.size > 0) toggleSelect(file); else handleFileClick(file); }}
                    onPointerDown={() => { setPressingKey(keyOf(file)); gridLongFired.current = false; gridTimer.current = setTimeout(() => { gridLongFired.current = true; haptic(30); toggleSelect(file); }, 500); }}
                    onPointerUp={() => { setPressingKey(''); clearTimeout(gridTimer.current); }}
                    onPointerLeave={() => { setPressingKey(''); clearTimeout(gridTimer.current); }}
                    onPointerCancel={() => { setPressingKey(''); clearTimeout(gridTimer.current); }}
                    onContextMenu={(e) => { e.preventDefault(); toggleSelect(file); }}
                    className={`press-dip relative glass rounded-[1.4rem] overflow-hidden cursor-pointer select-none ${pressingKey === keyOf(file) ? 'is-pressing' : ''} ${selected.has(keyOf(file)) ? 'ring-2 ring-violet-500' : ''}`}>
                    {selected.size > 0 && <span className={`absolute z-10 m-2 w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs ${selected.has(keyOf(file)) ? 'bg-violet-600 border-violet-600 text-white' : 'border-white/70 bg-black/20 text-transparent'}`}>✓</span>}
                    <div className="aspect-[4/3] bg-muted/30 flex items-center justify-center overflow-hidden">
                      {(file.mimeType?.includes('image') || file.mimeType?.includes('video')) ? (
                        <img src={directThumbUrl(file, 400)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e:any)=>{e.currentTarget.style.display='none';}} className="w-full h-full object-cover" />
                      ) : getFileIcon(file.mimeType)}
                    </div>
                    <div className="p-3">
                      <div className="flex items-start justify-between gap-1">
                        <p className="text-[13px] font-bold leading-snug break-all line-clamp-2 flex-1" title={file.name}>{file.name}</p>
                        <button type="button" aria-label={`Actions for ${file.name}`} title="File actions"
                          onClick={(e) => { e.stopPropagation(); setSelectedActionFile(file); }}
                          className="tap44 w-9 h-9 -mt-1.5 -mr-1.5 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted active:scale-90 transition-transform">
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{formatSize(file.size)} · {formatDate(file.modifiedTime)}{file.trashedTime ? (() => { const d = Math.max(0, 30 - Math.floor((Date.now() - new Date(file.trashedTime).getTime()) / 86400000)); return ` · ${d} ${d === 1 ? 'day' : 'days'} left`; })() : ''}</p>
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
                    <FileListItem file={file} selected={selected.has(keyOf(file))} selectMode={selected.size > 0} onLongPress={() => toggleSelect(file)} onClick={() => { if (selected.size > 0) toggleSelect(file); else handleFileClick(file); }} onActions={() => setSelectedActionFile(file)} />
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
        onPreview={() => selectedActionFile && handleFileClick(selectedActionFile)}
        onRename={async (fileId, newName) => {
          const res = await fetch(`/api/drives/${selectedActionFile?.driveId}/files/${fileId}/rename`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }), credentials: 'include' });
          if (res.ok) setFiles(prev => prev.map(f => f.id === fileId && f.driveId === selectedActionFile?.driveId ? { ...f, name: newName } : f));
        }}
        onDelete={async (fileId) => {
          const res = await fetch(`/api/drives/${selectedActionFile?.driveId}/files/${fileId}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) { setFiles(prev => prev.filter(f => !(f.id === fileId && f.driveId === selectedActionFile?.driveId))); toast('Moved to trash. Restore it within 30 days.', 'success'); }
          else toast('Could not move to trash. Please try again.', 'error');
        }}
        inTrash={mode === 'trash'}
        onRestore={async (fileId) => {
          const res = await fetch(`/api/drives/${selectedActionFile?.driveId}/files/${fileId}/restore`, { method: 'POST', credentials: 'include' });
          if (res.ok) { setFiles(prev => prev.filter(f => !(f.id === fileId && f.driveId === selectedActionFile?.driveId))); toast('Restored.', 'success'); }
          else toast('Could not restore. Please try again.', 'error');
        }}
        onPermanentDelete={async (fileId) => {
          const res = await fetch(`/api/drives/${selectedActionFile?.driveId}/files/${fileId}?permanent=1`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) { setFiles(prev => prev.filter(f => !(f.id === fileId && f.driveId === selectedActionFile?.driveId))); haptic([12, 40, 12]); toast('Deleted permanently.', 'success'); }
          else toast('Could not delete. Please try again.', 'error');
        }}
      />

      <FilePreviewModal file={previewFile} files={sortedFiles.filter((f:any) => isPreviewableFile(f.mimeType, f.name))} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
