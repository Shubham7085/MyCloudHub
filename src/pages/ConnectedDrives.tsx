import { useEffect, useState } from 'react';
import { toast, confirmDialog } from '../store/toastStore';
import { useSearchParams } from 'react-router-dom';
import { useDriveStore } from '../store/driveStore';
import { Button } from '../components/ui/Button';
import { HardDrive, Trash2, Plus, ExternalLink, RefreshCw, History, Files, CalendarClock } from 'lucide-react';
import { BackButton } from '../components/ui/BackButton';
import { startDriveConnect, startDriveConnectRedirect } from '../lib/driveConnect';

export function ConnectedDrives() {
  const { drives, history, isLoading, error, fetchDrives, fetchHistory, disconnectDrive, removeHistory } = useDriveStore();
  const [isSyncing, setIsSyncing] = useState<Record<string, boolean>>({});
  const [searchParams, setSearchParams] = useSearchParams();
  const [oauthNotice, setOauthNotice] = useState<{ type: 'success' | 'error'; message: string; canUseRedirect?: boolean; driveId?: string } | null>(null);

  useEffect(() => {
    fetchDrives();
    fetchHistory();
  }, [fetchDrives, fetchHistory]);

  // Backend does a full-page redirect back to /drives?connected=true (or ?error=...)
  // after the Google OAuth flow finishes. Pick that up here and clean the URL.
  useEffect(() => {
    if (searchParams.get('connected') === 'true') {
      setOauthNotice({ type: 'success', message: 'Google Drive connected successfully.' });
      fetchDrives();
      setSearchParams({}, { replace: true });
    } else if (searchParams.get('error')) {
      setOauthNotice({ type: 'error', message: searchParams.get('error') || 'Failed to connect drive.' });
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, fetchDrives]);

  const handleConnect = (driveId?: string) => {
    setOauthNotice(null);
    startDriveConnect(driveId, {
      onSuccess: () => { setOauthNotice({ type: 'success', message: 'Google Drive connected successfully.' }); fetchDrives(); },
      onError: (message, opts) => setOauthNotice({ type: 'error', message, canUseRedirect: opts.canUseRedirect, driveId }),
    });
  };

  const handleSync = async (driveId: string) => {
    setIsSyncing(prev => ({ ...prev, [driveId]: true }));
    try {
      const res = await fetch(`/api/drives/${driveId}/sync`, { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast(d.error || 'Sync failed. Please try again.', 'error');
      }
      await fetchDrives();
    } catch (err) {
      toast('Sync failed. Please try again.', 'error');
    } finally {
      setIsSyncing(prev => ({ ...prev, [driveId]: false }));
    }
  };

  const formatSize = (bytes: number) => {
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(1)} GB`;
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  };

  const formatDate = (iso: string | null) => iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

  if (isLoading && drives.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-8">
      <BackButton />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Connected Drives</h1>
          <p className="text-muted-foreground mt-1 text-sm font-medium">
            Manage your connected cloud storage accounts.
          </p>
        </div>
        <Button onClick={() => handleConnect()} className="gap-2 shrink-0">
          <Plus className="w-4 h-4" /> Connect Drive
        </Button>
      </div>

      {oauthNotice && (
        <div
          className={`p-4 rounded-xl text-sm border font-medium ${
            oauthNotice.type === 'success'
              ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
              : 'bg-red-50 text-red-600 border-red-100'
          }`}
        >
          <p>{oauthNotice.message}</p>
          {oauthNotice.type === 'error' && oauthNotice.canUseRedirect && (
            <Button size="sm" variant="secondary" className="mt-3" onClick={() => startDriveConnectRedirect(oauthNotice.driveId)}>
              Try full-page sign-in instead
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 text-red-600 p-4 rounded-xl text-sm border border-red-100 font-medium">
          {error}
        </div>
      )}

      {drives.length === 0 && history.length === 0 ? (
        <div className="text-center py-20 px-4 rounded-3xl border border-dashed border-border glass">
          <div className="mx-auto w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4 text-muted-foreground">
            <HardDrive className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-bold text-foreground mb-2">No Drives Connected</h3>
          <p className="text-muted-foreground mb-6 max-w-sm mx-auto font-medium">
            Connect your cloud storage accounts to start managing all your files in one place.
          </p>
          <Button onClick={() => handleConnect()} className="gap-2">
            <Plus className="w-4 h-4" /> Connect your first drive
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {drives.map(drive => {
            const usagePercent = drive.total_space ? (drive.used_space / drive.total_space) * 100 : 0;
            return (
              <div key={drive.id} className="glass rounded-3xl p-6 shadow-sm flex flex-col hover:border-blue-500/30 transition-colors">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    {drive.avatar_url ? (
                      <img src={drive.avatar_url} alt={drive.email} className="w-10 h-10 rounded-full" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold">
                        {drive.email[0].toUpperCase()}
                      </div>
                    )}
                    <div>
                      <h3 className="font-bold text-foreground">{drive.name || drive.email}</h3>
                      <p className="text-xs font-medium text-muted-foreground">{drive.provider}</p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-red-500 hover:text-red-600 hover:bg-red-50"
                    onClick={async () => {
                      if (await confirmDialog('Disconnect this drive?', 'Your files stay safe in Drive; only the MyCloudHub connection is removed.', 'Disconnect')) {
                        const ok = await disconnectDrive(drive.id);
                        if (ok) toast('Drive disconnected.', 'success');
                        else toast('Could not disconnect this drive. Please try again.', 'error');
                      }
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                
                <div className="mb-6 flex-1">
                  <div className="flex justify-between text-sm mb-2 font-medium">
                    <span className="text-muted-foreground">Storage Usage</span>
                    <span className="text-foreground">{formatSize(drive.used_space)} / {formatSize(drive.total_space)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-1000 ${
                        usagePercent > 90 ? 'bg-red-500' : usagePercent > 70 ? 'bg-amber-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${Math.min(usagePercent, 100)}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-border/60">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${drive.status === 'error' ? 'bg-red-500' : 'bg-emerald-500'}`} />
                    {drive.status === 'healthy' ? 'Connected' : 'Needs reconnect'}
                  </span>
                  
                  <div className="flex gap-2">
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="text-xs h-8 text-muted-foreground"
                      onClick={() => handleSync(drive.id)}
                      disabled={isSyncing[drive.id]}
                    >
                      <RefreshCw className={`w-3 h-3 mr-1.5 ${isSyncing[drive.id] ? 'animate-spin' : ''}`} />
                      Sync
                    </Button>
                    {drive.status === 'error' && (
                      <Button size="sm" className="text-xs h-8" onClick={() => handleConnect(drive.id)}>
                        Reconnect
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" className="text-xs h-8" onClick={() => window.open(`/drives/${drive.id}`, '_blank', 'noopener,noreferrer')}>
                      <ExternalLink className="w-3 h-3 mr-1.5" /> Open
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {history.length > 0 && (
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight flex items-center gap-2"><History className="w-5 h-5" /> Previously Connected Drives</h2>
            <p className="text-muted-foreground mt-1 text-sm font-medium">Drives you disconnected earlier. Your files are still safe in those Drive accounts.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {history.map(entry => (
              <div key={entry.id} className="glass rounded-3xl p-6 shadow-sm flex flex-col opacity-90">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {entry.avatar_url ? (
                      <img src={entry.avatar_url} alt={entry.email} className="w-10 h-10 rounded-full grayscale" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-muted text-muted-foreground flex items-center justify-center font-bold shrink-0">
                        {(entry.email || '?')[0].toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-bold text-foreground truncate">{entry.name || entry.email}</h3>
                      <p className="text-xs font-medium text-muted-foreground truncate">{entry.email}</p>
                    </div>
                  </div>
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-red-600 hover:bg-red-50 shrink-0" title="Remove from history"
                    onClick={async () => { if (await confirmDialog('Remove from history?', 'This only removes the record from MyCloudHub. Nothing in Drive is changed.', 'Remove')) { if (await removeHistory(entry.id)) toast('History entry removed.', 'success'); } }}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                <div className="space-y-2 text-sm font-medium flex-1">
                  <p className="flex items-center gap-2 text-muted-foreground"><CalendarClock className="w-4 h-4 shrink-0" /> Connected on <span className="text-foreground">{formatDate(entry.connected_at)}</span></p>
                  <p className="flex items-center gap-2 text-muted-foreground"><CalendarClock className="w-4 h-4 shrink-0" /> Disconnected on <span className="text-foreground">{formatDate(entry.disconnected_at)}</span></p>
                  <p className="flex items-center gap-2 text-muted-foreground"><Files className="w-4 h-4 shrink-0" /> Files at disconnect <span className="text-foreground">{entry.file_count === null ? 'Not recorded' : entry.file_count.toLocaleString('en-IN')}</span></p>
                  <p className="flex items-center gap-2 text-muted-foreground"><HardDrive className="w-4 h-4 shrink-0" /> Storage used <span className="text-foreground">{formatSize(entry.used_space)} / {formatSize(entry.total_space)}</span></p>
                </div>
                <div className="flex items-center justify-between pt-4 mt-4 border-t border-border/60">
                  <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-muted-foreground/50" /> Disconnected
                  </span>
                  <Button size="sm" className="text-xs h-8" onClick={() => handleConnect()}>Reconnect</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
