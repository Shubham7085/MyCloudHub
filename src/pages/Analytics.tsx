import { useState, useEffect, useCallback } from 'react';
import { toast, confirmDialog } from '../store/toastStore';
import { BackButton } from '../components/ui/BackButton';
import { fetchAllDriveFiles, findDuplicateGroups, trashFile, DuplicateGroup, SmartFile } from '../lib/smartFiles';
import { useDriveStore } from '../store/driveStore';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { File, Search, Trash2, ArrowRight, ShieldAlert } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { DuplicateGroups } from '../components/dashboard/DuplicateGroups';

import { formatSize } from '../lib/fileUtils';

export function Analytics() {
  const drives = useDriveStore(s => s.drives) || [];
  const drivesLoading = useDriveStore(s => s.isLoading);
  const [scanError, setScanError] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Same shared logic + dataset as the Dashboard Duplicates tile.
  // (The old /api/drives/analytics/duplicates endpoint was a stub
  // that always returned an empty list, hence "4 on tile, none here".)
  const scanForDuplicates = useCallback(async () => {
    setLoading(true);
    setScanned(true);
    setScanError('');
    try {
      setDuplicates(findDuplicateGroups(await fetchAllDriveFiles()));
    } catch (err) {
      console.error('Failed to scan duplicates', err);
      setScanError('Could not scan your drives. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { scanForDuplicates(); }, [scanForDuplicates]);

  const handleDelete = async (file: SmartFile) => {
    if (!(await confirmDialog(`Permanently delete "${file.name}"?`, 'This cannot be undone. The file will not go to trash.', 'Delete permanently'))) return;
    setDeletingId(`${file.driveId}-${file.id}`);
    try {
      if (await trashFile(file)) {
        setDuplicates(prev => prev
          .map(g => ({ ...g, files: g.files.filter(f => !(f.id === file.id && f.driveId === file.driveId)) }))
          .filter(g => g.files.length > 1)
          .map(g => ({ ...g, wasted: g.size * (g.files.length - 1) })));
      } else toast('Could not delete. Please try again.', 'error');
    } catch { toast('Could not delete. Please try again.', 'error'); }
    finally { setDeletingId(null); }
  };

  const totalSpace = drives.reduce((acc, d) => acc + (d.total_space || 0), 0);
  const usedSpace = drives.reduce((acc, d) => acc + (d.used_space || 0), 0);
  const freeSpace = totalSpace - usedSpace;

  if (drivesLoading && drives.length === 0) {
    return (
      <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6" aria-busy="true">
        <div className="h-9 w-56 rounded-2xl bg-muted animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[0,1,2].map(i => <div key={i} className="h-32 rounded-[1.75rem] bg-muted/70 animate-pulse" />)}
        </div>
        <div className="h-48 rounded-[1.75rem] bg-muted/70 animate-pulse" />
        <div className="h-64 rounded-[1.75rem] bg-muted/70 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6">
      <BackButton />
      <div>
        <h1 className="text-3xl font-bold text-foreground">Storage Analytics</h1>
        <p className="text-muted-foreground mt-2">Insights and optimization for your connected drives.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-gradient-to-br from-primary/10 to-transparent">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">Total capacity (all drives)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{formatSize(totalSpace)}</div>
            <p className="text-sm text-muted-foreground mt-1">Combined quota across {drives.length} connected drive{drives.length===1?'':'s'}</p>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-destructive/10 to-transparent">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">Used Space</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{formatSize(usedSpace)}</div>
            <p className="text-sm text-muted-foreground mt-1">{Math.round((usedSpace / (totalSpace || 1)) * 100)}% of total capacity · as reported by Google (includes Gmail & Google Photos on those accounts)</p>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-green-500/10 to-transparent">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">Free Space</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{formatSize(freeSpace)}</div>
            <p className="text-sm text-muted-foreground mt-1">Available for new files</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Usage by Drive</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {drives.map(drive => {
            const usagePercent = Math.round(((drive.used_space || 0) / (drive.total_space || 1)) * 100);
            return (
              <div key={drive.id} className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <img src={drive.avatar_url || '/google-drive-icon.png'} alt="" className="w-6 h-6 rounded-full" onError={(e) => { e.currentTarget.src = 'https://www.gstatic.com/images/branding/product/1x/drive_2020q4_48dp.png' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium truncate">{drive.email}</span>
                    <span className="text-sm text-muted-foreground shrink-0">{formatSize(drive.used_space || 0)} / {formatSize(drive.total_space || 0)}</span>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full ${usagePercent > 90 ? 'bg-destructive' : usagePercent > 75 ? 'bg-amber-500' : 'bg-primary'}`} 
                      style={{ width: `${Math.max(usagePercent, 2)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
          {drives.length === 0 && (
            <p className="text-center text-muted-foreground py-4">No connected drives.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between">
          <div>
            <CardTitle className="text-xl">Duplicate File Finder</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">Scan connected drives for duplicate files to free up space.</p>
          </div>
          <Button onClick={scanForDuplicates} disabled={loading} aria-busy={loading} className="gap-2 shrink-0">
            {loading ? <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" /> : <Search className="w-4 h-4" />}
            {loading ? 'Scanning…' : scanned ? 'Scan again' : 'Scan Now'}
          </Button>
        </CardHeader>
        <CardContent>
          {!scanned ? (
            <div className="py-12 flex flex-col items-center justify-center text-center border-2 border-dashed border-border/50 rounded-xl bg-muted/20">
              <ShieldAlert className="w-12 h-12 text-muted-foreground mb-4 opacity-50" />
              <h3 className="font-medium text-lg">Ready to scan</h3>
              <p className="text-muted-foreground text-sm mt-1 max-w-sm">Click "Scan Now" to search across all your connected drives for identical files taking up unnecessary space.</p>
            </div>
          ) : scanError ? (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <ShieldAlert className="w-10 h-10 text-destructive/70" />
              <p className="text-muted-foreground font-medium max-w-sm">{scanError}</p>
              <Button onClick={scanForDuplicates} className="gap-2"><Search className="w-4 h-4" /> Retry scan</Button>
            </div>
          ) : loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin mb-4" />
              <p className="text-muted-foreground font-medium">Analyzing drive contents...</p>
            </div>
          ) : duplicates.length > 0 ? (
            <DuplicateGroups groups={duplicates} onDeleted={(keys) => setDuplicates(prev => prev
              .map(g => ({ ...g, files: g.files.filter(f => !keys.has(`${f.driveId}-${f.id}`)) }))
              .filter(g => g.files.length > 1)
              .map(g => ({ ...g, wasted: g.size * (g.files.length - 1) })))} />
          ) : (
            <div className="py-12 text-center text-green-500 font-medium">
              Great news! No duplicate files were found across your drives.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
