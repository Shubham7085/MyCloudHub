import { useEffect, useState } from 'react';
import { Eye, UserPlus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { toast, confirmDialog } from '../../store/toastStore';

// Owner-only card: assign the read-only "viewer" role by email.
// Viewers can only view this account's photos and videos — the server
// blocks upload, delete, backup, share, download and settings for them.
export function ViewerAccessCard() {
  const [viewers, setViewers] = useState<{ email: string; createdAt?: string }[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const r = await fetch('/api/drives/roles', { credentials: 'include' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) setViewers(d.viewers || []);
    } catch { /* keep empty */ } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    const value = email.trim().toLowerCase();
    if (!value) return;
    setBusy(true);
    try {
      const r = await fetch('/api/drives/roles', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: value, role: 'viewer' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not add viewer.');
      setEmail('');
      toast(d.message || 'Viewer added.', 'success');
      await load();
    } catch (e: any) { toast(e?.message || 'Could not add viewer.', 'error'); }
    finally { setBusy(false); }
  };

  const remove = async (viewerEmail: string) => {
    if (!(await confirmDialog(`Remove viewer access for ${viewerEmail}?`, 'They will immediately lose access to your photos and videos.', 'Remove viewer'))) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/drives/roles/${encodeURIComponent(viewerEmail)}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) throw new Error();
      setViewers(prev => prev.filter(v => v.email !== viewerEmail));
      toast('Viewer access removed.', 'success');
    } catch { toast('Could not remove viewer. Please try again.', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm">
      <h3 className="font-bold text-foreground mb-2 flex items-center gap-2 text-lg tracking-tight">
        <Eye className="w-5 h-5 text-blue-500" /> Viewer access (read-only)
      </h3>
      <p className="text-sm text-muted-foreground font-medium mb-5">
        Add a person by email to give them the <b>viewer</b> role. They can only view your photos and videos.
        Upload, delete, backup, share, download and settings are blocked for them. If they do not have an
        account yet, they must sign up with the same email.
      </p>
      <div className="flex flex-col sm:flex-row gap-2.5">
        <Input type="email" value={email} onChange={(e: any) => setEmail(e.target.value)}
          placeholder="viewer@example.com" autoComplete="email" className="flex-1"
          onKeyDown={(e: any) => e.key === 'Enter' && add()} />
        <Button onClick={add} isLoading={busy} disabled={!email.trim()} className="rounded-xl px-5 gap-2 shrink-0">
          <UserPlus className="w-4 h-4" /> Add viewer
        </Button>
      </div>
      <div className="mt-5 space-y-2">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading viewers…</p>
        ) : viewers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No viewers yet. Only you can access your library.</p>
        ) : viewers.map(v => (
          <div key={v.email} className="flex items-center gap-3 rounded-2xl bg-background/60 border border-border/60 px-4 py-3">
            <span className="w-9 h-9 shrink-0 rounded-full bg-blue-500/10 text-blue-600 flex items-center justify-center"><Eye className="w-4 h-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-foreground truncate">{v.email}</span>
              <span className="block text-[11px] text-muted-foreground font-medium">Viewer · read-only · photos &amp; videos only</span>
            </span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove(v.email)}
              className="text-red-500 shrink-0" aria-label={`Remove viewer ${v.email}`}>
              <Trash2 className="w-4 h-4 mr-1" /> Remove
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
