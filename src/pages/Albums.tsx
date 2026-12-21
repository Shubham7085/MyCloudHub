import { useEffect, useMemo, useState } from 'react';
import { Images, Plus, Trash2, X, Check, Play, Sparkles, Pencil, ArrowLeft, Search } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { BackButton } from '../components/ui/BackButton';
import { toast, confirmDialog } from '../store/toastStore';
import { countLabel } from '../lib/fileUtils';
import { haptic } from '../lib/haptics';

interface AlbumItem { driveId: string; fileId: string; name: string; mimeType: string; addedAt?: string }
interface Album { id: string; name: string; items: AlbumItem[]; itemCount: number; created_at?: string }
interface MemoryGroup { year: number; yearsAgo: number; items: any[] }

const thumb = (driveId: string, fileId: string, size = 400) =>
  `/api/drives/${driveId}/files/${fileId}/thumbnail?size=${size}`;

function Thumb({ driveId, fileId, name, mimeType, className }: any) {
  const [err, setErr] = useState(false);
  if (err) return <div className={`bg-muted flex items-center justify-center text-muted-foreground ${className}`}><Images className="w-6 h-6" /></div>;
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <img src={thumb(driveId, fileId)} alt={name || ''} loading="lazy" className="w-full h-full object-cover" onError={() => setErr(true)} />
      {String(mimeType || '').startsWith('video/') && (
        <span className="absolute inset-0 flex items-center justify-center"><span className="bg-black/50 text-white rounded-full p-1.5"><Play className="w-4 h-4" /></span></span>
      )}
    </div>
  );
}

export function Albums() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [memories, setMemories] = useState<MemoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [picker, setPicker] = useState(false);
  const [pickerFiles, setPickerFiles] = useState<any[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState('');

  const open = albums.find(a => a.id === openId) || null;

  const load = async () => {
    try {
      const now = new Date();
      const [a, m] = await Promise.all([
        fetch('/api/drives/albums', { credentials: 'include' }).then(r => r.json()).catch(() => ({})),
        fetch(`/api/drives/memories?month=${now.getMonth() + 1}&day=${now.getDate()}&year=${now.getFullYear()}`, { credentials: 'include' }).then(r => r.json()).catch(() => ({})),
      ]);
      setAlbums(a.albums || []);
      setMemories(m.memories || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const createAlbum = async () => {
    const name = newName.trim();
    if (!name) return;
    const res = await fetch('/api/drives/albums', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    if (res.ok) { const d = await res.json(); setAlbums(prev => [d.album, ...prev]); setNewName(''); setCreating(false); setOpenId(d.album.id); toast('Album created.', 'success'); }
    else toast('Could not create album.', 'error');
  };

  const deleteAlbum = async (album: Album) => {
    if (!(await confirmDialog(`Delete album "${album.name}"?`, 'Only the album is removed. Photos stay safe in Drive.', 'Delete'))) return;
    const res = await fetch(`/api/drives/albums/${album.id}`, { method: 'DELETE', credentials: 'include' });
    if (res.ok) { setAlbums(prev => prev.filter(a => a.id !== album.id)); setOpenId(null); toast('Album deleted.', 'success'); }
  };

  const renameAlbum = async () => {
    if (!open || !renameText.trim()) return;
    const res = await fetch(`/api/drives/albums/${open.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: renameText.trim() }) });
    if (res.ok) { const d = await res.json(); setAlbums(prev => prev.map(a => a.id === open.id ? d.album : a)); setRenaming(false); }
  };

  const removeItem = async (item: AlbumItem) => {
    if (!open) return;
    const res = await fetch(`/api/drives/albums/${open.id}/items/${item.driveId}/${item.fileId}`, { method: 'DELETE', credentials: 'include' });
    if (res.ok) { const d = await res.json(); setAlbums(prev => prev.map(a => a.id === open.id ? d.album : a)); toast('Removed from album.', 'success'); }
  };

  const openPicker = async () => {
    setPicker(true); setSelected(new Set()); setQuery('');
    if (pickerFiles.length) return;
    setPickerLoading(true);
    try {
      const d = await fetch('/api/drives/all/all', { credentials: 'include' }).then(r => r.json());
      setPickerFiles((d.files || []).filter((f: any) => String(f.mimeType).startsWith('image/') || String(f.mimeType).startsWith('video/')));
    } catch { toast('Could not load photos.', 'error'); }
    finally { setPickerLoading(false); }
  };

  const addSelected = async () => {
    if (!open || selected.size === 0) return;
    const items = pickerFiles.filter(f => selected.has(`${f.driveId}_${f.id}`))
      .map(f => ({ driveId: f.driveId, fileId: f.id, name: f.name, mimeType: f.mimeType }));
    const res = await fetch(`/api/drives/albums/${open.id}/items`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
    if (res.ok) { const d = await res.json(); setAlbums(prev => prev.map(a => a.id === open.id ? d.album : a)); setPicker(false); toast(`${d.added} photo(s) added to album.`, 'success'); }
    else toast('Could not add photos.', 'error');
  };

  const visiblePicker = useMemo(() =>
    pickerFiles.filter(f => !query || String(f.name).toLowerCase().includes(query.toLowerCase())).slice(0, 300),
  [pickerFiles, query]);

  if (loading) return <div className="flex-1 flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" /></div>;

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-8 pb-24">
      <BackButton />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Albums</h1>
          <p className="text-muted-foreground mt-1 text-sm font-medium">Your memories and photo albums, from all connected drives.</p>
        </div>
        <Button onClick={() => setCreating(v => !v)} className="gap-2 shrink-0"><Plus className="w-4 h-4" /> New Album</Button>
      </div>

      {creating && (
        <div className="glass rounded-3xl p-4 flex gap-2">
          <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Album name, e.g. Family Trip"
            className="flex-1 min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-blue-500"
            onKeyDown={e => e.key === 'Enter' && createAlbum()} autoFocus />
          <Button onClick={createAlbum} disabled={!newName.trim()}>Create</Button>
        </div>
      )}

      {/* Memories on this day */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight flex items-center gap-2"><Sparkles className="w-5 h-5 text-amber-500" /> Memories — On This Day</h2>
        {memories.length === 0 ? (
          <p className="text-sm text-muted-foreground font-medium glass rounded-3xl p-5">No photos or videos from this date in earlier years. When a memory comes up, it will show here.</p>
        ) : memories.map(g => (
          <div key={g.year} className="space-y-2">
            <p className="text-sm font-bold">{g.yearsAgo} {g.yearsAgo === 1 ? 'year' : 'years'} ago · {g.year}</p>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4">
              {g.items.map((f: any) => (
                <Thumb key={`${f.driveId}_${f.id}`} driveId={f.driveId} fileId={f.id} name={f.name} mimeType={f.mimeType}
                  className="w-32 h-32 shrink-0 rounded-2xl" />
              ))}
            </div>
          </div>
        ))}
      </section>

      {/* Album detail or grid */}
      {open ? (
        <section className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="ghost" size="sm" onClick={() => setOpenId(null)} className="gap-1"><ArrowLeft className="w-4 h-4" /> Albums</Button>
            {renaming ? (
              <>
                <input value={renameText} onChange={e => setRenameText(e.target.value)} autoFocus
                  className="flex-1 min-w-32 rounded-xl border border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-blue-500"
                  onKeyDown={e => e.key === 'Enter' && renameAlbum()} />
                <Button size="sm" onClick={renameAlbum}>Save</Button>
              </>
            ) : (
              <>
                <h2 className="text-lg font-bold truncate">{open.name}</h2>
                <span className="text-xs text-muted-foreground font-medium">{countLabel(open.itemCount, 'item')}</span>
                <Button variant="ghost" size="icon" title="Rename album" onClick={() => { setRenameText(open.name); setRenaming(true); }}><Pencil className="w-4 h-4" /></Button>
                <Button variant="ghost" size="icon" title="Delete album" className="text-red-500 hover:bg-red-50" onClick={() => deleteAlbum(open)}><Trash2 className="w-4 h-4" /></Button>
              </>
            )}
            <Button size="sm" className="ml-auto gap-1" onClick={openPicker}><Plus className="w-4 h-4" /> Add Photos</Button>
          </div>
          {open.items.length === 0 ? (
            <p className="text-sm text-muted-foreground font-medium glass rounded-3xl p-5 text-center">This album is empty. Tap Add Photos to add pictures from your drives.</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
              {open.items.map(item => (
                <div key={`${item.driveId}_${item.fileId}`} className="relative group">
                  <Thumb driveId={item.driveId} fileId={item.fileId} name={item.name} mimeType={item.mimeType} className="aspect-square rounded-2xl w-full" />
                  <button title="Remove from album" onClick={() => removeItem(item)}
                    className="absolute top-1.5 right-1.5 bg-black/55 text-white rounded-full p-1 active:scale-90">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">My Albums</h2>
          {albums.length === 0 ? (
            <p className="text-sm text-muted-foreground font-medium glass rounded-3xl p-5 text-center">No albums yet. Tap New Album to create your first one.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {albums.map(album => (
                <button key={album.id} onClick={() => setOpenId(album.id)} className="text-left glass rounded-3xl overflow-hidden shadow-sm hover:border-blue-500/30 transition-colors">
                  {album.items[0]
                    ? <Thumb driveId={album.items[0].driveId} fileId={album.items[0].fileId} name={album.name} mimeType={album.items[0].mimeType} className="aspect-square w-full" />
                    : <div className="aspect-square w-full bg-muted flex items-center justify-center text-muted-foreground"><Images className="w-10 h-10" /></div>}
                  <div className="p-3">
                    <p className="font-bold truncate">{album.name}</p>
                    <p className="text-xs text-muted-foreground font-medium">{countLabel(album.itemCount, 'item')}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Photo picker */}
      {picker && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setPicker(false)}>
          <div className="bg-background w-full max-w-2xl max-h-[88vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-border space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">Add Photos</h3>
                <Button variant="ghost" size="icon" onClick={() => setPicker(false)}><X className="w-5 h-5" /></Button>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
                <Search className="w-4 h-4 text-muted-foreground" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search photos"
                  className="flex-1 min-w-0 bg-transparent text-sm outline-none" />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {pickerLoading ? <p className="text-sm text-muted-foreground text-center py-10 font-medium">Loading photos…</p>
              : visiblePicker.length === 0 ? <p className="text-sm text-muted-foreground text-center py-10 font-medium">No photos found.</p>
              : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {visiblePicker.map((f: any) => {
                    const key = `${f.driveId}_${f.id}`; const sel = selected.has(key);
                    return (
                      <button key={key} className="relative" onClick={() => setSelected(prev => { const n = new Set(prev); sel ? n.delete(key) : n.add(key); return n; })}>
                        <Thumb driveId={f.driveId} fileId={f.id} name={f.name} mimeType={f.mimeType} className={`aspect-square rounded-2xl w-full ${sel ? 'ring-4 ring-blue-500' : ''}`} />
                        {sel && <span className="absolute top-1.5 right-1.5 bg-blue-600 text-white rounded-full p-1"><Check className="w-3.5 h-3.5" /></span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="p-4 border-t border-border">
              <Button className="w-full" disabled={selected.size === 0} onClick={addSelected}>
                Add {selected.size > 0 ? `${selected.size} ` : ''}to Album
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
