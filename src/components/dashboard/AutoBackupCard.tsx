import { useEffect, useRef, useState } from 'react';
import { Camera, FolderOpen, RefreshCw } from 'lucide-react';
import { Button } from '../ui/Button';
import { toast } from '../../store/toastStore';
import { useDriveStore } from '../../store/driveStore';
import {
  getBackupSettings, saveBackupSettings, supportsFolderHandle,
  pickBackupFolder, runBackupScan, ensureBackupDriveFolder, BackupSettings,
} from '../../lib/autoBackup';

// Auto photo backup settings (Profile). See lib/autoBackup.ts for the
// honest platform limits — backup runs while the app is open.
export function AutoBackupCard() {
  const drives = useDriveStore(s => s.drives);
  const [settings, setSettings] = useState<BackupSettings>(getBackupSettings);
  const [busy, setBusy] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const photosInput = useRef<HTMLInputElement>(null);
  const hasHandle = supportsFolderHandle();

  useEffect(() => {
    const sync = () => setSettings(getBackupSettings());
    window.addEventListener('mch-backup-settings', sync);
    return () => window.removeEventListener('mch-backup-settings', sync);
  }, []);
  useEffect(() => {
    if (!settings.driveId && drives.length) saveBackupSettings({ driveId: drives[0].id });
  }, [drives, settings.driveId]);

  const toggle = async () => {
    const next = !settings.enabled;
    saveBackupSettings({ enabled: next });
    if (next) {
      toast('Auto backup is on. It runs while MyCloudHub is open.', 'success');
      void runBackupScan(undefined, { quiet: true });
    }
  };

  const chooseFolder = async () => {
    try {
      const name = await pickBackupFolder();
      if (name) {
        saveBackupSettings({ folderName: name, enabled: true });
        toast(`Folder "${name}" selected. Scanning for new photos…`, 'info');
        void runBackupScan();
      }
    } catch { /* user cancelled the picker */ }
  };

  const onPicked = async (files: FileList | null, label: string) => {
    if (!files?.length) return;
    saveBackupSettings({ folderName: label, enabled: true });
    setBusy(true);
    try {
      if (settings.driveId) await ensureBackupDriveFolder(settings.driveId);
      await runBackupScan([...files]);
    } finally { setBusy(false); }
  };

  const backupNow = async () => {
    setBusy(true);
    try {
      if (hasHandle && settings.folderName) await runBackupScan();
      else folderInput.current?.click();
    } finally { setBusy(false); }
  };

  return (
    <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-medium text-foreground">
          <span className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <Camera className="w-5 h-5 text-blue-500" /> Auto photo backup
          </span>
          <span className="block text-xs text-muted-foreground mt-1.5 font-normal leading-relaxed">
            New photos and videos from your chosen folder upload to a "MyCloudHub Backup" folder in Drive.
            Backup runs <b>while MyCloudHub is open</b> — it checks every 15 minutes and when you return to the app.
            A web app cannot read your gallery in the background, so keep the app open until the upload finishes.
          </span>
        </span>
        <button role="switch" aria-checked={settings.enabled} aria-label="Auto photo backup" onClick={toggle}
          className={`w-12 h-7 shrink-0 rounded-full p-1 transition-colors ${settings.enabled ? 'bg-gradient-to-r from-blue-600 to-violet-600' : 'bg-muted'}`}>
          <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${settings.enabled ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div>
        <label className="block text-sm font-medium text-foreground mb-1.5">Back up to Drive</label>
        <select className="w-full h-11 rounded-xl bg-background/60 border border-border/60 px-3 text-sm font-medium text-foreground outline-none focus:border-blue-500"
          value={settings.driveId}
          onChange={e => saveBackupSettings({ driveId: e.target.value, folderId: '' })}>
          {drives.length === 0 && <option value="">Connect a Drive first</option>}
          {drives.map(d => <option key={d.id} value={d.id}>{d.email || d.name}</option>)}
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {hasHandle ? (
          <Button variant="outline" className="rounded-xl" onClick={chooseFolder}>
            <FolderOpen className="w-4 h-4 mr-2" /> {settings.folderName ? `Folder: ${settings.folderName}` : 'Choose photo folder'}
          </Button>
        ) : (
          <>
            <Button variant="outline" className="rounded-xl" onClick={() => folderInput.current?.click()}>
              <FolderOpen className="w-4 h-4 mr-2" /> Choose photo folder
            </Button>
            <Button variant="outline" className="rounded-xl" onClick={() => photosInput.current?.click()}>
              <Camera className="w-4 h-4 mr-2" /> Select photos
            </Button>
          </>
        )}
        <Button className="rounded-xl" isLoading={busy} disabled={!settings.driveId} onClick={backupNow}>
          <RefreshCw className="w-4 h-4 mr-2" /> Back up now
        </Button>
      </div>

      {!hasHandle && (
        <p className="text-xs text-muted-foreground">
          On this browser the folder cannot be remembered, so tap "Choose photo folder" or "Back up now" and pick
          your camera folder each time — photos already backed up are skipped automatically.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {settings.lastRun
          ? `Last checked ${new Date(settings.lastRun).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} · ${settings.backedCount} file${settings.backedCount === 1 ? '' : 's'} backed up from this device.`
          : 'Not backed up yet from this device.'}
      </p>

      {/* Fallback pickers (no File System Access API) */}
      <input ref={folderInput} type="file" className="hidden" multiple accept="image/*,video/*"
        {...({ webkitdirectory: '' } as any)}
        onChange={e => { void onPicked(e.target.files, 'Selected folder'); e.target.value = ''; }} />
      <input ref={photosInput} type="file" className="hidden" multiple accept="image/*,video/*"
        onChange={e => { void onPicked(e.target.files, 'Selected photos'); e.target.value = ''; }} />
    </div>
  );
}
