import { useEffect, useState, useCallback } from 'react';
import { Lock, LockOpen, ShieldCheck, Download, Undo2, Trash2, Eye, Folder } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { BackButton } from '../components/ui/BackButton';
import { toast, confirmDialog } from '../store/toastStore';
import { formatSize, formatDate, getFileIcon, isFolder, driveThumbUrl, isPreviewableFile } from '../lib/fileUtils';
import { getVaultToken, setVaultToken, vaultHeaders } from '../lib/vault';
import { FilePreviewModal, PreviewableFile } from '../components/dashboard/FilePreviewModal';
import { downloadWithNotification } from '../lib/download';
import { haptic } from '../lib/haptics';

// Private Vault: files/folders moved here are hidden from every list and
// search in MyCloudHub and need the vault password to open. They still live
// in the user's Google Drive (the vault hides them in this app only).
export function Vault() {
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<PreviewableFile | null>(null);
  const [changing, setChanging] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const loadItems = useCallback(async () => {
    const r = await fetch('/api/drives/vault/items', { credentials: 'include', headers: vaultHeaders() });
    if (r.status === 423) { setUnlocked(false); setVaultToken(''); return; }
    const d = await r.json().catch(() => ({}));
    setItems(d.items || []);
    setUnlocked(true);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/drives/vault/status', { credentials: 'include', headers: vaultHeaders() });
        const d = await r.json().catch(() => ({}));
        setHasPassword(!!d.hasPassword);
        if (d.hasPassword && d.unlocked) await loadItems();
      } catch { setHasPassword(false); }
      setLoading(false);
    })();
  }, [loadItems]);

  const setup = async () => {
    if (password.length < 4) { setError('Use at least 4 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/drives/vault/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ password }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not set vault password.');
      setVaultToken(d.token); setHasPassword(true); setPassword(''); setConfirm('');
      await loadItems();
      toast('Vault password set. Use "Move to Private Vault" on any file to hide it here.', 'success');
    } catch (e: any) { setError(e?.message || 'Something went wrong.'); }
    finally { setBusy(false); }
  };

  const unlock = async () => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/drives/vault/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ password }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not unlock.');
      setVaultToken(d.token); setPassword('');
      await loadItems();
    } catch (e: any) { setError(e?.message || 'Something went wrong.'); }
    finally { setBusy(false); }
  };

  const lockNow = () => { setVaultToken(''); setUnlocked(false); setItems([]); setPreview(null); };

  const removeFromVault = async (item: any) => {
    const r = await fetch(`/api/drives/vault/items/${item.driveId}/${item.id}`, { method: 'DELETE', credentials: 'include', headers: vaultHeaders() });
    if (r.ok) { setItems(prev => prev.filter(x => !(x.driveId === item.driveId && x.id === item.id))); toast('Removed from vault. It is visible in your files again.', 'success'); }
    else toast('Could not remove from vault.', 'error');
  };

  const trashItem = async (item: any) => {
    if (!(await confirmDialog(`Move "${item.name}" to trash?`, 'You can restore it from Trash within 30 days.', 'Move to trash'))) return;
    const r = await fetch(`/api/drives/${item.driveId}/files/${item.id}`, { method: 'DELETE', credentials: 'include', headers: vaultHeaders() });
    if (r.ok) { setItems(prev => prev.filter(x => !(x.driveId === item.driveId && x.id === item.id))); haptic([12, 40, 12]); toast('Moved to trash.', 'success'); }
    else toast('Could not move to trash.', 'error');
  };

  const changePassword = async () => {
    if (newPassword.length < 4) { toast('Use at least 4 characters.', 'error'); return; }
    setBusy(true);
    try {
      const r = await fetch('/api/drives/vault/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', ...vaultHeaders() }, credentials: 'include', body: JSON.stringify({ password: newPassword }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not change password.');
      setVaultToken(d.token); setNewPassword(''); setChanging(false);
      toast('Vault password changed.', 'success');
    } catch (e: any) { toast(e?.message || 'Could not change password.', 'error'); }
    finally { setBusy(false); }
  };

  const token = getVaultToken();
  const previewFiles: PreviewableFile[] = items
    .filter(i => isPreviewableFile(i.mimeType, i.name))
    .map(i => ({ ...i, vaultToken: token, inVault: true }));

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-6 lg:p-8">
      <div className="flex items-center gap-3 mb-2">
        <BackButton />
        <Lock className="w-6 h-6 text-violet-500" />
        <h1 className="text-xl sm:text-2xl font-bold text-foreground whitespace-nowrap">Private Vault</h1>
        {unlocked && <Button variant="outline" size="sm" className="ml-auto rounded-full shrink-0 whitespace-nowrap" onClick={lockNow}><Lock className="w-4 h-4 mr-1.5" /> Lock now</Button>}
      </div>
      <p className="text-sm text-muted-foreground mb-6 ml-1">
        Files and folders in the vault are hidden from All Files, Recent, search and categories, and need your vault
        password to open here. They still stay in your Google Drive — the vault hides them inside MyCloudHub.
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground gap-3">
          <div className="w-7 h-7 rounded-full border-2 border-primary border-t-transparent animate-spin" /> Loading vault…
        </div>
      ) : !unlocked ? (
        <div className="glass rounded-3xl p-6 sm:p-8 max-w-md mx-auto shadow-sm">
          <div className="flex flex-col items-center text-center mb-5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shadow-lg mb-3">
              {hasPassword ? <Lock className="w-7 h-7" /> : <ShieldCheck className="w-7 h-7" />}
            </div>
            <h2 className="font-bold text-lg">{hasPassword ? 'Enter vault password' : 'Create a vault password'}</h2>
            <p className="text-sm text-muted-foreground mt-1">
              {hasPassword ? 'The vault locks again after 15 minutes or when you close the app.'
                : 'This password is separate from your account password. If you forget it, vault items stay hidden in the app (they remain in Google Drive).'}
            </p>
          </div>
          <div className="space-y-3">
            <Input type="password" placeholder="Vault password" value={password} autoComplete={hasPassword ? 'current-password' : 'new-password'}
              onChange={(e: any) => setPassword(e.target.value)}
              onKeyDown={(e: any) => e.key === 'Enter' && (hasPassword ? unlock() : setup())} />
            {!hasPassword && (
              <Input type="password" placeholder="Confirm vault password" value={confirm} autoComplete="new-password"
                onChange={(e: any) => setConfirm(e.target.value)}
                onKeyDown={(e: any) => e.key === 'Enter' && setup()} />
            )}
            {error && <p className="text-sm font-medium text-red-500">{error}</p>}
            <Button className="w-full rounded-xl" isLoading={busy} onClick={hasPassword ? unlock : setup}>
              {hasPassword ? <><LockOpen className="w-4 h-4 mr-2" /> Unlock vault</> : 'Set password and open vault'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {items.length === 0 ? (
            <div className="glass rounded-3xl p-10 text-center text-muted-foreground">
              <Lock className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-semibold text-foreground">Your vault is empty</p>
              <p className="text-sm mt-1">Open any file's 3-dot menu and choose "Move to Private Vault".</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {items.map(item => (
                <div key={`${item.driveId}-${item.id}`} className="glass rounded-[1.4rem] overflow-hidden">
                  <button type="button" className="block w-full aspect-[4/3] bg-muted/30 relative"
                    onClick={() => {
                      if (isPreviewableFile(item.mimeType, item.name))
                        setPreview({ ...item, vaultToken: token, inVault: true });
                      else toast('Preview is not available for this file type. Use Download for this file.', 'info');
                    }}>
                    {(item.mimeType?.includes('image') || item.mimeType?.includes('video')) ? (
                      <img src={driveThumbUrl(item.driveId, item.id, 400, token)} alt="" loading="lazy"
                        onError={(e: any) => { e.currentTarget.style.display = 'none'; }}
                        className="w-full h-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center">
                        {isFolder(item.mimeType) ? <Folder className="w-10 h-10 text-blue-500 fill-blue-500/20" /> : getFileIcon(item.mimeType)}
                      </span>
                    )}
                  </button>
                  <div className="p-3">
                    <p className="text-[13px] font-bold leading-snug break-all line-clamp-2" title={item.name}>{item.name}</p>
                    <p className="text-xs text-muted-foreground mt-1">{formatSize(item.size)}{item.modifiedTime ? ` · ${formatDate(item.modifiedTime)}` : ''}</p>
                    <div className="flex gap-1.5 mt-2.5">
                      <button type="button" aria-label={`Preview ${item.name}`} title="Preview"
                        onClick={() => isPreviewableFile(item.mimeType, item.name)
                          ? setPreview({ ...item, vaultToken: token, inVault: true })
                          : toast('Preview is not available for this file type. Use Download for this file.', 'info')}
                        className="flex-1 h-11 rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground hover:text-foreground active:scale-95 transition"><Eye className="w-4 h-4" /></button>
                      <button type="button" aria-label={`Download ${item.name}`} title="Download"
                        onClick={() => void downloadWithNotification(`/api/drives/${item.driveId}/files/${item.id}/download?vt=${encodeURIComponent(token)}`, item.name, Number(item.size) || undefined)}
                        className="flex-1 h-11 rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground hover:text-foreground active:scale-95 transition"><Download className="w-4 h-4" /></button>
                      <button type="button" aria-label={`Remove ${item.name} from vault`} title="Remove from vault"
                        onClick={() => removeFromVault(item)}
                        className="flex-1 h-11 rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground hover:text-foreground active:scale-95 transition"><Undo2 className="w-4 h-4" /></button>
                      <button type="button" aria-label={`Move ${item.name} to trash`} title="Move to trash"
                        onClick={() => trashItem(item)}
                        className="flex-1 h-11 rounded-full bg-red-500/10 flex items-center justify-center text-red-500 active:scale-95 transition"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="glass rounded-3xl p-5 mt-6 max-w-md">
            <h3 className="font-bold mb-2">Vault password</h3>
            {!changing ? (
              <Button variant="outline" className="rounded-xl" onClick={() => setChanging(true)}>Change vault password</Button>
            ) : (
              <div className="space-y-3">
                <Input type="password" placeholder="New vault password" value={newPassword} autoComplete="new-password"
                  onChange={(e: any) => setNewPassword(e.target.value)} />
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setChanging(false)}>Cancel</Button>
                  <Button isLoading={busy} onClick={changePassword}>Save new password</Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <FilePreviewModal file={preview} files={previewFiles} onClose={() => setPreview(null)} />
    </div>
  );
}
