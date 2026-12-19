import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Lock } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

export function SharePage() {
  const { token } = useParams();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [needsPw, setNeedsPw] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (password = '') => {
    setBusy(true);
    try {
      const r = await fetch(`/api/drives/share/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setName(d.name); setError(''); setNeedsPw(false); }
      else { setError(d.error || 'This link is not working'); setNeedsPw(!!d.needsPassword); }
    } catch { setError('Network error'); }
    setBusy(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [token]);

  const download = async () => {
    const r = await fetch(`/api/drives/share/${token}/download`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (!r.ok) { const d = await r.json().catch(() => ({})); setError(d.error || 'Download failed'); return; }
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name || 'shared-file'; a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-xl">
        <img src="/logo-icon.png" alt="" className="w-14 h-14 mx-auto" />
        <h1 className="font-bold text-lg mt-3">MyCloudHub shared file</h1>
        {name ? <>
          <p className="text-sm text-muted-foreground mt-2 break-words">{name}</p>
          <Button className="w-full mt-5 gap-2" onClick={download}><Download className="w-4 h-4" /> Download</Button>
        </> : <>
          {needsPw && <div className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground flex items-center justify-center gap-1"><Lock className="w-4 h-4" /> This file is password protected</p>
            <Input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Password" onKeyDown={e => e.key === 'Enter' && load(pw)} />
            <Button className="w-full" disabled={busy} onClick={() => load(pw)}>Open</Button>
          </div>}
          {error && <p className="text-sm text-red-500 mt-3">{error}</p>}
          {busy && <p className="text-sm text-muted-foreground mt-3">Loading…</p>}
        </>}
      </div>
    </div>
  );
}
