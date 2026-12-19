import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Trash2, Edit2, Download, Link as LinkIcon, Check, Share2, Archive } from 'lucide-react';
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
}

export function FileActionModal({ isOpen, onClose, file, driveId, onRename, onDelete }: FileActionModalProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [shareDays, setShareDays] = useState(7);
  const [sharePw, setSharePw] = useState('');
  const [sharing, setSharing] = useState(false);
  const makeShare = async () => {
    setSharing(true);
    try {
      const r = await fetch(`/api/drives/${driveId}/files/${file.id}/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ days: shareDays, password: sharePw, name: file.name }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setShareUrl(d.url); navigator.clipboard.writeText(d.url).catch(() => {}); }
    } finally { setSharing(false); }
  };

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
    await onDelete(file.id);
    setIsDeleting(false);
    onClose();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="bg-card w-full max-w-md rounded-xl shadow-lg border border-border overflow-hidden"
        >
          <div className="flex items-center justify-between p-4 border-b border-border">
            <h3 className="font-semibold text-lg truncate pr-4">{file.name}</h3>
            <Button variant="ghost" size="icon" onClick={onClose} className="shrink-0 h-8 w-8">
              <X className="w-4 h-4" />
            </Button>
          </div>
          <div className="p-4 flex flex-col gap-2">
            {!isRenaming && !isDeleting && (
              <>
                <Button 
                  variant="outline" 
                  className="justify-start w-full"
                  onClick={() => void downloadWithNotification(`/api/drives/${driveId}/files/${file.id}/download`, file.name, Number(file.size) || undefined)}
                >
                  <Download className="w-4 h-4 mr-2" /> Download
                </Button>
                <Button 
                  variant="outline" 
                  className="justify-start w-full"
                  onClick={handleCopyLink}
                >
                  {copied ? <Check className="w-4 h-4 mr-2 text-green-500" /> : <LinkIcon className="w-4 h-4 mr-2" />}
                  {copied ? 'Link Copied!' : 'Copy Link'}
                </Button>
                {file.mimeType?.includes('folder') && (
                  <Button variant="outline" className="justify-start w-full" onClick={() => void downloadWithNotification(`/api/drives/${driveId}/folders/${file.id}/zip`, `${file.name}.zip`)}>
                    <Archive className="w-4 h-4 mr-2" /> Folder ZIP download
                  </Button>
                )}
                {true && (
                  <div className="rounded-xl border border-border p-3 space-y-2">
                    <p className="text-sm font-semibold flex items-center gap-2"><Share2 className="w-4 h-4" /> Share link — preview first (expiry and password)</p>
                    <div className="flex gap-2">
                      <select value={shareDays} onChange={e => setShareDays(Number(e.target.value))} className="rounded-lg border border-border bg-background px-2 text-sm">
                        <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
                      </select>
                      <Input value={sharePw} onChange={e => setSharePw(e.target.value)} placeholder="Password (optional)" className="flex-1" />
                    </div>
                    <Button variant="outline" className="w-full" disabled={sharing} onClick={makeShare}>{sharing ? 'Creating…' : 'Create share link and copy'}</Button>
                    {shareUrl && <p className="text-xs break-all text-primary">{shareUrl}</p>}
                  </div>
                )}
                <Button 
                  variant="outline" 
                  className="justify-start w-full"
                  onClick={() => {
                    setNewName(file.name);
                    setIsRenaming(true);
                  }}
                >
                  <Edit2 className="w-4 h-4 mr-2" /> Rename
                </Button>
                <Button 
                  variant="destructive" 
                  className="justify-start w-full"
                  onClick={() => setIsDeleting(true)}
                >
                  <Trash2 className="w-4 h-4 mr-2" /> Delete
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
                <p className="text-sm text-muted-foreground">Permanently delete this {file.mimeType.includes('folder') ? 'folder and everything inside it' : 'file'}? This cannot be undone — it will not go to trash.</p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setIsDeleting(false)}>Cancel</Button>
                  <Button variant="destructive" onClick={handleDelete}>Delete permanently</Button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
