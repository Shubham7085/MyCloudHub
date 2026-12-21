import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Lock, File, Folder, Eye, X } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { downloadWithNotification } from '../lib/download';
import { fmtBytes } from '../lib/notify';

interface SharedFile { id: string; name: string; mimeType: string; size: number; isFolder: boolean; hasThumbnail: boolean; }
interface ShareMeta {
  name: string; isFolder: boolean; mimeType: string; size: number;
  hasThumbnail: boolean; files: SharedFile[]; previewToken: string; expiresAt: string;
}

const previewKind = (mime = '') =>
  mime.startsWith('image/') ? 'image'
  : mime.startsWith('video/') ? 'video'
  : mime.startsWith('audio/') ? 'audio'
  : mime === 'application/pdf' || mime.startsWith('text/') ? 'frame'
  : 'none';

export function SharePage() {
  const { token } = useParams();
  const [meta, setMeta] = useState<ShareMeta | null>(null);
  const [error, setError] = useState('');
  const [needsPw, setNeedsPw] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<SharedFile | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState<Record<string, boolean>>({});
  const [videoCompat, setVideoCompat] = useState<Record<string, boolean>>({});

  const load = async (password = '') => {
    setBusy(true);
    try {
      const r = await fetch(`/api/drives/share/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setMeta(d); setError(''); setNeedsPw(false); setPwError(''); }
      else {
        setError(d.error || 'This link is not working'); setNeedsPw(!!d.needsPassword);
        // A password was actually submitted and rejected: say so visibly
        // instead of silently re-showing the same prompt.
        if (d.needsPassword && password) setPwError('Incorrect password — please try again.');
      }
    } catch { setError('Network error'); if (password) setPwError('Network error — please try again.'); }
    setBusy(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [token]);

  const previewUrl = (fileId?: string, compat = false) =>
    `/api/drives/share/${token}/preview?pt=${encodeURIComponent(meta?.previewToken || '')}${fileId ? `&f=${encodeURIComponent(fileId)}` : ''}${compat ? '&compat=1' : ''}`;
  const thumbUrl = (fileId?: string) =>
    `/api/drives/share/${token}/thumb?pt=${encodeURIComponent(meta?.previewToken || '')}${fileId ? `&f=${encodeURIComponent(fileId)}` : ''}`;

  const download = async (fileId?: string, name?: string, size?: number) => {
    await downloadWithNotification(`/api/drives/share/${token}/download`, name || meta?.name || 'shared-file', size,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw, fileId }) });
  };

  const renderPreview = (mime: string, fileId?: string, name?: string) => {
    const kind = previewKind(mime);
    const key = fileId || 'main';
    const done = () => setPreviewLoaded(s => ({ ...s, [key]: true }));
    const spinner = !previewLoaded[key] && kind !== 'none' ? (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground" aria-busy="true">
        <span className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <span className="text-xs font-medium">Loading preview…</span>
      </div>) : null;
    const wrap = (el: ReactNode, h = 'min-h-[40vh]') => (
      <div className={`relative w-full ${h} rounded-2xl bg-muted/40 overflow-hidden`}>{spinner}{el}</div>);
    if (kind === 'image') return wrap(<img src={previewUrl(fileId)} alt={name || ''} onLoad={done} onError={done} className={`w-full max-h-[65vh] object-contain transition-opacity ${previewLoaded[key] ? 'opacity-100' : 'opacity-0'}`} />);
    if (kind === 'video') return wrap(<video key={key + (videoCompat[key] ? ':compat' : '')} src={previewUrl(fileId, !!videoCompat[key])} controls playsInline preload="auto" onLoadedData={done} onError={() => { if (!videoCompat[key]) setVideoCompat(m => ({ ...m, [key]: true })); else done(); }} className="w-full max-h-[65vh] bg-black" />);
    if (kind === 'audio') return <audio src={previewUrl(fileId)} controls className="w-full" />;
    if (kind === 'frame') return wrap(<iframe src={previewUrl(fileId)} title={name || 'Preview'} onLoad={done} className="w-full h-[65vh] bg-white" />, 'h-[65vh]');
    return (
      <div className="rounded-2xl bg-muted/50 py-10 px-4">
        <File className="w-12 h-12 mx-auto text-muted-foreground" />
        <p className="text-sm text-muted-foreground mt-3">Preview is not available for this file type. You can download it below.</p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background flex items-start sm:items-center justify-center px-4 py-8">
      <div className={`w-full ${meta?.isFolder ? 'max-w-2xl' : 'max-w-lg'} rounded-3xl border border-border bg-card p-5 sm:p-6 text-center shadow-xl`}>
        <img src="/logo-icon.png" alt="" className="w-14 h-14 mx-auto rounded-2xl" />
        <h1 className="font-bold text-lg mt-3">MyCloudHub {meta?.isFolder ? 'shared folder' : 'shared file'}</h1>

        {meta && !meta.isFolder && <>
          <p className="text-sm text-muted-foreground mt-1 break-words">{meta.name} · {fmtBytes(meta.size)}</p>
          <div className="mt-4">{renderPreview(meta.mimeType, undefined, meta.name)}</div>
          <Button className="w-full mt-5 gap-2" onClick={() => download(undefined, undefined, meta.size)}><Download className="w-4 h-4" /> Download</Button>
        </>}

        {meta && meta.isFolder && <>
          <p className="text-sm text-muted-foreground mt-1 break-words">{meta.name} · {meta.files.length} item{meta.files.length === 1 ? '' : 's'}</p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-left">
            {meta.files.map(f => (
              <div key={f.id} className="rounded-2xl border border-border overflow-hidden bg-background">
                <button type="button" className="block w-full" disabled={f.isFolder}
                  onClick={() => setViewing(f)} aria-label={`Preview ${f.name}`}>
                  {f.hasThumbnail && !f.isFolder
                    ? <img src={thumbUrl(f.id)} alt="" loading="lazy" className="w-full h-28 object-cover" />
                    : <div className="w-full h-28 flex items-center justify-center bg-muted/50">
                        {f.isFolder ? <Folder className="w-10 h-10 text-amber-500" /> : <File className="w-10 h-10 text-muted-foreground" />}
                      </div>}
                </button>
                <div className="p-2.5">
                  <p className="text-xs font-medium truncate" title={f.name}>{f.name}</p>
                  <p className="text-xs text-muted-foreground">{f.isFolder ? 'Folder' : fmtBytes(f.size)}</p>
                  {!f.isFolder && <div className="flex gap-1.5 mt-2">
                    <Button variant="outline" className="flex-1 h-10 text-xs gap-1" onClick={() => setViewing(f)}><Eye className="w-3.5 h-3.5" /> Preview</Button>
                    <Button variant="outline" className="tap44 h-10 px-2.5" onClick={() => download(f.id, f.name, f.size)} aria-label={`Download ${f.name}`}><Download className="w-3.5 h-3.5" /></Button>
                  </div>}
                </div>
              </div>
            ))}
            {!meta.files.length && <p className="col-span-full text-sm text-muted-foreground py-8">This folder is empty.</p>}
          </div>
          {!!meta.files.length && <Button className="w-full mt-5 gap-2" onClick={() => download(undefined, `${meta.name}.zip`, meta.files.reduce((a, f) => a + (f.size || 0), 0))}><Download className="w-4 h-4" /> Download all as ZIP</Button>}
        </>}

        {!meta && <>
          {needsPw && <div className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground flex items-center justify-center gap-1"><Lock className="w-4 h-4" /> This file is password protected</p>
            <Input type="password" value={pw} onChange={e => { setPw(e.target.value); setPwError(''); }} placeholder="Password" aria-invalid={!!pwError}
              className={pwError ? 'border-red-500 focus-visible:ring-red-500' : ''} onKeyDown={e => e.key === 'Enter' && load(pw)} />
            {pwError && <p role="alert" className="text-sm font-medium text-red-500">{pwError}</p>}
            <Button className="w-full" disabled={busy} onClick={() => load(pw)}>Open preview</Button>
          </div>}
          {error && !needsPw && <p className="text-sm text-red-500 mt-3">{error}</p>}
          {busy && <p className="text-sm text-muted-foreground mt-3">Loading preview…</p>}
        </>}
      </div>

      {viewing && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setViewing(null)}>
          <div className="w-full max-w-2xl rounded-3xl bg-card p-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <p className="flex-1 text-sm font-medium truncate text-left">{viewing.name}</p>
              <Button variant="outline" className="h-11 gap-1" onClick={() => download(viewing.id, viewing.name, viewing.size)}><Download className="w-4 h-4" /> Download</Button>
              <Button variant="outline" className="tap44 h-11 px-2.5" onClick={() => setViewing(null)} aria-label="Close preview"><X className="w-4 h-4" /></Button>
            </div>
            {renderPreview(viewing.mimeType, viewing.id, viewing.name)}
          </div>
        </div>
      )}
    </div>
  );
}
