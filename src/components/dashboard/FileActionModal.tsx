import { useState, useEffect } from 'react';
import { motion, AnimatePresence, useDragControls } from 'motion/react';
import { X, Trash2, Edit2, Download, Link as LinkIcon, Check, Share2, Archive, Eye, Star, Copy, FolderInput, Info, Lock, RotateCcw } from 'lucide-react';
import { addToVault } from '../../lib/vault';
import { useDriveStore } from '../../store/driveStore';
import { toast } from '../../store/toastStore';
import { formatSize, formatDate } from '../../lib/fileUtils';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { downloadWithNotification } from '../../lib/download';

interface FileActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  file: any;
  driveId: string;
  onRename: (fileId: string, newName: string) => Promise<void>;
  onDelete: (fileId: string) => Promise<void>;
  onPreview?: () => void;
  inTrash?: boolean;
  onRestore?: (fileId: string) => Promise<void>;
  onPermanentDelete?: (fileId: string) => Promise<void>;
}

export function FileActionModal({ isOpen, onClose, file, driveId, onRename, onDelete, onPreview, inTrash, onRestore, onPermanentDelete }: FileActionModalProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [shareDays, setShareDays] = useState(7);
  const [sharePw, setSharePw] = useState('');
  const [sharing, setSharing] = useState(false);
  const drives = useDriveStore(s => s.drives);
  const dragControls = useDragControls();
  const [panel, setPanel] = useState<''|'details'|'copy'|'move'>('');
  const [details, setDetails] = useState<any>(null);
  const [destDrive, setDestDrive] = useState('');
  const [destFolders, setDestFolders] = useState<any[]>([]);
  const [destFolder, setDestFolder] = useState('root');
  const [starred, setStarred] = useState<boolean|undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const makeShare = async () => {
    setSharing(true);
    try {
      const r = await fetch(`/api/drives/${driveId}/files/${file.id}/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ days: shareDays, password: sharePw, name: file.name }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setShareUrl(d.url); navigator.clipboard.writeText(d.url).catch(() => {}); }
    } finally { setSharing(false); }
  };

  useEffect(() => { if (isOpen) { setIsRenaming(false); setIsDeleting(false); setCopied(false); setShareUrl(''); setSharePw(''); setPanel(''); setDetails(null); setStarred(file?.starred); setDestDrive(driveId); setDestFolder('root'); } }, [isOpen, file?.id]);
  if (!isOpen || !file) return null;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(file.webViewLink || '');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRename = async () => {
    if (!newName.trim() || newName === file.name) {
      setIsRenaming(false);
      return;
    }
    await onRename(file.id, newName);
    setIsRenaming(false);
    onClose();
  };

  const handleDelete = async () => {
    if (inTrash && onPermanentDelete) await onPermanentDelete(file.id);
    else await onDelete(file.id);
    setIsDeleting(false);
    onClose();
  };
  const doVault = async () => {
    setBusy(true);
    const r = await addToVault(file, driveId);
    setBusy(false);
    if (r.ok) { toast('Moved to Private Vault. It is now hidden everywhere else.', 'success'); window.dispatchEvent(new CustomEvent('mch-files-changed')); onClose(); }
    else if (r.code === 'VAULT_NO_PASSWORD') toast('Set a vault password first — open Private Vault from the menu.', 'error');
    else toast(r.error || 'Could not move to vault.', 'error');
  };

  const loadDestFolders = async (dId: string) => {
    setDestDrive(dId); setDestFolder('root'); setDestFolders([]);
    try { const r = await fetch(`/api/drives/${dId}/files?folderId=root&sortBy=name&sortDir=asc`, { credentials: 'include' }); const d = await r.json(); setDestFolders((d.files||[]).filter((f:any)=>f.mimeType==='application/vnd.google-apps.folder')); } catch {}
  };
  const doCopyMove = async (move: boolean) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/drives/${driveId}/files/${file.id}/copy`, { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({ destDriveId: destDrive || driveId, destFolderId: destFolder, move }) });
      const d = await r.json().catch(()=>({}));
      if (!r.ok) throw new Error(d.error || 'Failed');
      toast(move ? 'Moved.' : 'Copied.', 'success'); onClose();
      window.dispatchEvent(new CustomEvent('mch-files-changed'));
    } catch (e:any) { toast(e?.message || 'Could not complete. Please try again.', 'error'); }
    finally { setBusy(false); }
  };
  const doStar = async () => {
    const next = !starred; setBusy(true);
    try { const r = await fetch(`/api/drives/${driveId}/files/${file.id}/star`, { method:'PATCH', headers:{'Content-Type':'application/json'}, credentials:'include', body: JSON.stringify({ starred: next }) });
      if (!r.ok) throw new Error(); setStarred(next); toast(next?'Starred.':'Star removed.','success');
    } catch { toast('Could not update star.','error'); } finally { setBusy(false); }
  };
  const openDetails = async () => {
    setPanel(panel==='details'?'':'details');
    if (!details) { try { const r = await fetch(`/api/drives/${driveId}/files/${file.id}/details`, { credentials:'include' }); const d = await r.json(); setDetails(d.file || {}); } catch { setDetails({}); } }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-background/80 backdrop-blur-sm" onClick={onClose}>
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 36, mass: 0.9 }}
          drag="y" dragListener={false} dragControls={dragControls}
          dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => { if (info.offset.y > 90 || info.velocity.y > 550) onClose(); }}
          className="bg-card w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[1.75rem] sm:rounded-[1.75rem] shadow-lg border border-border pb-[env(safe-area-inset-bottom)]" onClick={(e) => e.stopPropagation()}
        >
          {/* Grab handle + header: drag down from here to dismiss the sheet.
              Drag starts only from this area so the list below still scrolls. */}
          <div className="sticky top-0 bg-card z-10 rounded-t-[1.75rem] touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => dragControls.start(e)}>
            <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-11 rounded-full bg-foreground/20" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <h3 className="font-semibold text-lg truncate pr-4">{file.name}</h3>
              <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="tap44 shrink-0 h-9 w-9"
                onPointerDown={(e) => e.stopPropagation()}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>
          <div className="p-4 flex flex-col gap-2">
            {!isRenaming && !isDeleting && (
              <>
                {onPreview && (
                  <Button variant="outline" className="justify-start w-full min-h-12 text-[15px]" onClick={() => { onClose(); onPreview(); }}>
                    <Eye className="w-4 h-4 mr-2" /> Preview
                  </Button>
                )}
                <Button 
                  variant="outline" 
                  className="justify-start w-full min-h-12 text-[15px]"
                  onClick={() => void downloadWithNotification(`/api/drives/${driveId}/files/${file.id}/download`, file.name, Number(file.size) || undefined)}
                >
                  <Download className="w-4 h-4 mr-2" /> Download
                </Button>
                <Button 
                  variant="outline" 
                  className="justify-start w-full min-h-12 text-[15px]"
                  onClick={handleCopyLink}
                >
                  {copied ? <Check className="w-4 h-4 mr-2 text-green-500" /> : <LinkIcon className="w-4 h-4 mr-2" />}
                  {copied ? 'Link Copied!' : 'Copy Link'}
                </Button>
                {file.mimeType?.includes('folder') && (
                  <Button variant="outline" className="justify-start w-full min-h-12 text-[15px]" onClick={() => void downloadWithNotification(`/api/drives/${driveId}/folders/${file.id}/zip`, `${file.name}.zip`)}>
                    <Archive className="w-4 h-4 mr-2" /> Folder ZIP download
                  </Button>
                )}
                {!inTrash && (
                  <div className="rounded-xl border border-border p-3 space-y-2">
                    <p className="text-sm font-semibold flex items-center gap-2"><Share2 className="w-4 h-4" /> Share link — preview first (expiry and password)</p>
                    <div className="flex gap-2">
                      <select value={shareDays} onChange={e => setShareDays(Number(e.target.value))} className="rounded-lg border border-border bg-background px-2 text-sm">
                        <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
                      </select>
                      <Input type="password" autoComplete="new-password" value={sharePw} onChange={e => setSharePw(e.target.value)} placeholder="Password (optional)" className="flex-1" />
                    </div>
                    <Button variant="outline" className="w-full" disabled={sharing} onClick={makeShare}>{sharing ? 'Creating…' : 'Create share link and copy'}</Button>
                    {shareUrl && <p className="text-xs break-all text-primary">{shareUrl}</p>}
                  </div>
                )}
                {!inTrash && (
                <Button
                  variant="outline"
                  className="justify-start w-full min-h-12 text-[15px]"
                  onClick={() => {
                    setNewName(file.name);
                    setIsRenaming(true);
                  }}
                >
                  <Edit2 className="w-4 h-4 mr-2" /> Rename
                </Button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {!inTrash && <Button variant="outline" className="justify-start min-h-12" disabled={busy} onClick={doStar}><Star className={`w-4 h-4 mr-2 ${starred?'fill-amber-400 text-amber-400':''}`} />{starred?'Starred':'Star'}</Button>}
                  <Button variant="outline" className="justify-start min-h-12" onClick={openDetails}><Info className="w-4 h-4 mr-2" />Details</Button>
                  {!inTrash && <Button variant="outline" className="justify-start min-h-12" onClick={() => { setPanel(panel==='copy'?'':'copy'); loadDestFolders(destDrive||driveId); }}><Copy className="w-4 h-4 mr-2" />Copy to…</Button>}
                  {!inTrash && <Button variant="outline" className="justify-start min-h-12" onClick={() => { setPanel(panel==='move'?'':'move'); loadDestFolders(destDrive||driveId); }}><FolderInput className="w-4 h-4 mr-2" />Move to…</Button>}
                </div>
                {panel==='details' && (
                  <div className="rounded-xl border border-border p-3 text-sm space-y-1.5">
                    {!details ? <p className="text-muted-foreground">Loading details…</p> : <>
                      <p><b>Size:</b> {formatSize(details.size ?? file.size)}</p>
                      <p><b>Type:</b> {details.mimeType || file.mimeType || '—'}</p>
                      {(details.createdTime||file.createdTime) && <p><b>Created:</b> {formatDate(details.createdTime||file.createdTime)}</p>}
                      {(details.modifiedTime||file.modifiedTime) && <p><b>Modified:</b> {formatDate(details.modifiedTime||file.modifiedTime)}</p>}
                      {details.owners?.[0] && <p><b>Owner:</b> {details.owners[0].displayName || details.owners[0].emailAddress}</p>}
                      {details.md5Checksum && <p className="break-all"><b>MD5:</b> {details.md5Checksum}</p>}
                    </>}
                  </div>
                )}
                {(panel==='copy'||panel==='move') && (
                  <div className="rounded-xl border border-border p-3 space-y-2">
                    <p className="text-sm font-semibold">{panel==='move'?'Move':'Copy'} to drive and folder</p>
                    <select value={destDrive||driveId} onChange={e=>loadDestFolders(e.target.value)} className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm">
                      {(drives.length?drives:[{id:driveId,email:'This drive'}]).map((d:any)=><option key={d.id} value={d.id}>{d.email||d.name||d.id}</option>)}
                    </select>
                    <select value={destFolder} onChange={e=>setDestFolder(e.target.value)} className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm">
                      <option value="root">Root folder</option>
                      {destFolders.map((f:any)=><option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                    <Button className="w-full" disabled={busy} onClick={()=>doCopyMove(panel==='move')}>{busy?'Working…':panel==='move'?'Move here':'Copy here'}</Button>
                  </div>
                )}
                {!inTrash && (
                  <Button variant="outline" className="justify-start w-full min-h-12 text-[15px]" disabled={busy} onClick={doVault}>
                    <Lock className="w-4 h-4 mr-2" /> Move to Private Vault
                  </Button>
                )}
                {inTrash && onRestore && (
                  <Button variant="outline" className="justify-start w-full min-h-12 text-[15px]" disabled={busy} onClick={async () => { setBusy(true); await onRestore(file.id); setBusy(false); onClose(); }}>
                    <RotateCcw className="w-4 h-4 mr-2" /> Restore
                  </Button>
                )}
                <Button
                  variant="destructive"
                  className="justify-start w-full min-h-12 text-[15px]"
                  onClick={() => setIsDeleting(true)}
                >
                  <Trash2 className="w-4 h-4 mr-2" /> {inTrash ? 'Delete permanently' : 'Move to trash'}
                </Button>
              </>
            )}

            {isRenaming && (
              <div className="flex flex-col gap-4">
                <Input 
                  value={newName} 
                  onChange={e => setNewName(e.target.value)}
                  placeholder="Enter new name"
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleRename()}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setIsRenaming(false)}>Cancel</Button>
                  <Button onClick={handleRename}>Save</Button>
                </div>
              </div>
            )}

            {isDeleting && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">{inTrash
                  ? `Permanently delete this ${file.mimeType?.includes('folder') ? 'folder and everything inside it' : 'file'}? This cannot be undone.`
                  : `Move this ${file.mimeType?.includes('folder') ? 'folder and everything inside it' : 'file'} to trash? You can restore it from Trash within 30 days.`}</p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setIsDeleting(false)}>Cancel</Button>
                  <Button variant="destructive" onClick={handleDelete}>{inTrash ? 'Delete permanently' : 'Move to trash'}</Button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
