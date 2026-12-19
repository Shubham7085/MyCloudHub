import { useForm } from 'react-hook-form';
import { toast } from '../store/toastStore';
import { BackButton } from '../components/ui/BackButton';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { useDriveStore } from '../store/driveStore';
import { usePrefsStore } from '../store/prefsStore';
import { formatSize } from '../lib/fileUtils';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { AvatarCropModal } from '../components/profile/AvatarCropModal';
import { BulkAiAnalyze } from '../components/dashboard/BulkAiAnalyze';
import { AutoBackupCard } from '../components/dashboard/AutoBackupCard';
import { ViewerAccessCard } from '../components/profile/ViewerAccessCard';
import { Eye } from 'lucide-react';
import { LogOut, User, Mail, Globe, Palette, Camera, HardDrive, ShieldCheck, Bell, Trash2, LayoutGrid, UploadCloud, ChevronRight, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { notifySystem, requestNotificationPermission } from '../lib/notify';

const profileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  username: z.string().min(3, 'Username must be at least 3 characters'),
  timezone: z.string(),
  language: z.string(),
});
type ProfileForm = z.infer<typeof profileSchema>;

const TIMEZONES = [
  ['Asia/Kolkata', 'Asia/Kolkata (IST, UTC+5:30)'],
  ['Asia/Dubai', 'Asia/Dubai (GST, UTC+4)'],
  ['Asia/Singapore', 'Asia/Singapore (SGT, UTC+8)'],
  ['Europe/London', 'Europe/London (GMT/BST)'],
  ['America/New_York', 'America/New_York (ET)'],
  ['America/Los_Angeles', 'America/Los_Angeles (PT)'],
  ['UTC', 'UTC'],
];
const LANGUAGES = ['English (India)', 'English (US)', 'Hindi', 'Hinglish'];

const selectCls = 'w-full h-11 rounded-xl bg-background/60 border border-border/60 px-3 text-sm font-medium text-foreground outline-none focus:border-blue-500';

export function Profile() {
  const { user, logout, setUser } = useAuthStore();
  const { theme, setTheme, uiStyle, setUiStyle } = useThemeStore();
  const { drives, fetchDrives } = useDriveStore();
  const prefs = usePrefsStore();
  const [isSaved, setIsSaved] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState('');
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [aiStatus,setAiStatus]=useState<any>(null);
  useEffect(()=>{fetch('/api/drives/ai/status',{credentials:'include'}).then(r=>r.json()).then(setAiStatus).catch(()=>setAiStatus({configured:false}));},[]);
  const [pwBusy, setPwBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { fetchDrives(); }, [fetchDrives]);
  useEffect(() => { if (window.location.hash === '#auto-backup') setTimeout(() => document.getElementById('auto-backup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350); }, []);

  const totalUsed = drives.reduce((a, d) => a + (d.used_space || 0), 0);
  const totalCap = drives.reduce((a, d) => a + (d.total_space || 0), 0);
  const pct = totalCap ? Math.min(100, (totalUsed / totalCap) * 100) : 0;

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user?.name || '',
      email: user?.email || '',
      username: user?.username || user?.name?.toLowerCase().replace(/\s/g, '') || '',
      timezone: prefs.timezone || 'Asia/Kolkata',
      language: prefs.language || 'English (India)',
    }
  });

  const onSubmit = async (data: ProfileForm) => {
    try {
      const response = await fetch('/api/auth/profile', {
        method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: data.name, username: data.username, timezone: data.timezone, language: data.language })
      });
      if (!response.ok) throw new Error('Failed to update profile');
      prefs.setPrefs({ timezone: data.timezone, language: data.language });
      if (user) setUser({ ...user, name: data.name, username: data.username, timezone: data.timezone, language: data.language });
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    } catch {
      toast('Failed to update profile', 'error');
    }
  };

  const onAvatar = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setAvatarMsg('Please choose an image file.'); return; }
    setCropFile(file);
  };

  const saveAvatar = async (dataUrl: string) => {
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: dataUrl }),
      });
      if (!res.ok) throw new Error();
      if (user) setUser({ ...user, avatar: dataUrl });
      setAvatarMsg('Profile photo updated.');
      setCropFile(null);
    } catch { setAvatarMsg('Photo upload failed, try again.'); }
  };

  const changePassword = async () => {
    setPwMsg(null);
    if (pw.next.length < 8) { setPwMsg({ ok: false, text: 'New password kam se kam 8 characters ka ho.' }); return; }
    if (pw.next !== pw.confirm) { setPwMsg({ ok: false, text: 'New password and confirmation do not match.' }); return; }
    setPwBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: pw.current, newPassword: pw.next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Password change failed');
      setPw({ current: '', next: '', confirm: '' });
      setPwMsg({ ok: true, text: 'Password changed.' });
    } catch (err: any) {
      setPwMsg({ ok: false, text: err.message || 'Password change failed' });
    } finally { setPwBusy(false); }
  };

  const toggleNotifications = async (on: boolean) => {
    if (!on) { prefs.setPrefs({ notifications: false }); return; }
    const perm = await requestNotificationPermission();
    if (perm === 'unsupported') { toast('This browser does not support notifications. In-app messages will still be shown.', 'error'); prefs.setPrefs({ notifications: false }); return; }
    if (perm !== 'granted') { toast('Notifications are blocked in the browser. Allow them in the site settings, then turn this on again.', 'error'); prefs.setPrefs({ notifications: false }); return; }
    prefs.setPrefs({ notifications: true });
    toast('Notifications are on. You will see live progress and completion notifications for uploads and downloads.', 'success');
    setTimeout(() => void notifySystem('MyCloudHub', 'Notifications are on.'), 50);
  };

  // Viewers get a read-only account page: no settings, backup or drive controls.
  if (user?.role === 'viewer') {
    return (
      <div className="max-w-2xl mx-auto space-y-6 pb-8">
        <BackButton />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Your account</h1>
          <p className="text-muted-foreground text-sm mt-1 font-medium">Read-only viewer access.</p>
        </div>
        <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm text-center">
          <Avatar src={user?.avatar || `https://api.dicebear.com/7.x/notionists/svg?seed=${user?.name}&backgroundColor=transparent`}
            fallback={user?.name?.charAt(0) || 'U'} size="lg" className="w-24 h-24 mx-auto ring-4 ring-muted shadow-sm" />
          <h3 className="font-bold text-foreground text-lg tracking-tight mt-4">{user?.name}</h3>
          <p className="text-sm font-medium text-muted-foreground break-all">{user?.email}</p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 px-4 py-1.5 text-xs font-bold">
            <Eye className="w-3.5 h-3.5" /> Viewer · read-only
          </p>
          <p className="text-sm text-muted-foreground font-medium mt-4">
            You can view photos and videos{user?.viewerOf?.length ? ` shared by ${user.viewerOf.map(o => o.name || o.email).join(', ')}` : ''}.
            Upload, delete, backup, share, download and settings are not available with viewer access.
          </p>
          <div className="mt-8 pt-6 border-t border-border/60">
            <Button variant="danger" className="w-full gap-2 rounded-xl" onClick={logout}>
              <LogOut className="w-4 h-4" /> Sign Out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-8">
      <BackButton />
      {cropFile && <AvatarCropModal file={cropFile} onCancel={() => setCropFile(null)} onSave={saveAvatar} />}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Profile Settings</h1>
        <p className="text-muted-foreground text-sm mt-1 font-medium">Manage your account details and preferences.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-6">
          <div className="glass rounded-3xl p-6 text-center shadow-sm">
            <div className="relative inline-block mb-4">
              <Avatar
                src={user?.avatar || `https://api.dicebear.com/7.x/notionists/svg?seed=${user?.name}&backgroundColor=transparent`}
                fallback={user?.name?.charAt(0) || 'U'}
                size="lg"
                className="w-28 h-28 ring-4 ring-muted shadow-sm"
              />
              <button aria-label="Change profile photo" onClick={() => fileRef.current?.click()} className="absolute bottom-0 right-0 p-2.5 bg-blue-600 text-white rounded-full shadow-lg hover:bg-blue-700 transition-colors">
                <Camera className="w-4 h-4" />
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onAvatar} />
            </div>
            <h3 className="font-bold text-foreground text-lg tracking-tight">{user?.name}</h3>
            <p className="text-sm font-medium text-muted-foreground break-all">{user?.email}</p>
            {avatarMsg && <p className="text-xs font-medium text-emerald-600 mt-2">{avatarMsg}</p>}
            <div className="mt-8 pt-6 border-t border-border/60">
              <Button variant="danger" className="w-full gap-2 rounded-xl" onClick={logout}>
                <LogOut className="w-4 h-4" /> Sign Out
              </Button>
            </div>
          </div>

          {/* Storage summary */}
          <div className="glass rounded-3xl p-6 shadow-sm">
            <h3 className="font-bold text-foreground mb-4 flex items-center gap-2 tracking-tight">
              <HardDrive className="w-5 h-5 text-blue-500" /> Storage
            </h3>
            <p className="text-sm font-semibold text-foreground">{formatSize(totalUsed)} <span className="text-muted-foreground font-medium">of {formatSize(totalCap)}</span></p>
            <div className="h-2.5 rounded-full bg-muted/70 mt-2 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600" style={{ width: `${Math.max(pct, totalUsed ? 1 : 0)}%` }} />
            </div>
            <p className="text-xs font-medium text-muted-foreground mt-2">{pct.toFixed(2)}% used · <span className="text-emerald-600 font-bold">{formatSize(Math.max(0, totalCap - totalUsed))} free</span> · {drives.length} drives</p>
            <div className="mt-4 space-y-2">
              {drives.map(d => (
                <div key={d.id} className="flex items-center justify-between gap-2 text-xs font-medium">
                  <span className="truncate text-foreground">{d.email}</span>
                  <span className="shrink-0 text-muted-foreground">{formatSize(Math.max(0, d.total_space - d.used_space))} free</span>
                </div>
              ))}
              {drives.length === 0 && <p className="text-xs text-muted-foreground">No drives connected yet.</p>}
            </div>
            <Link to="/drives" className="mt-4 flex items-center justify-between rounded-2xl bg-background/60 border border-border/60 px-4 py-3 text-sm font-semibold text-foreground">
              Manage Connected Drives <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-6">
          {isSaved && (
            <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 p-4 rounded-2xl text-sm font-medium">
              Your profile has been updated successfully.
            </div>
          )}

          <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm">
            <h3 className="font-bold text-foreground mb-6 flex items-center gap-2 text-lg tracking-tight">
              <User className="w-5 h-5 text-blue-500" /> Personal Information
            </h3>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Full Name</label>
                  <Input {...register('name')} icon={<User className="w-4 h-4" />} className={errors.name ? 'border-red-500' : ''} />
                  {errors.name && <p className="mt-1.5 text-xs font-medium text-red-500">{errors.name.message}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Username</label>
                  <Input {...register('username')} icon={<span className="text-muted-foreground font-medium text-sm">@</span>} className={errors.username ? 'border-red-500' : ''} />
                  {errors.username && <p className="mt-1.5 text-xs font-medium text-red-500">{errors.username.message}</p>}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-foreground mb-1.5">Email Address</label>
                  <Input {...register('email')} type="email" readOnly aria-readonly="true" title="Email cannot be changed"
                    icon={<Mail className="w-4 h-4" />} className="opacity-70 cursor-not-allowed" />
                  <p className="mt-1.5 text-xs text-muted-foreground">Your email address cannot be changed.</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5"><Globe className="w-4 h-4 inline mr-1" />Timezone</label>
                  <select {...register('timezone')} className={selectCls}>
                    {TIMEZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5"><Globe className="w-4 h-4 inline mr-1" />Language</label>
                  <select {...register('language')} className={selectCls}>
                    {LANGUAGES.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
              </div>
              <div className="pt-2 flex justify-end">
                <Button type="submit" isLoading={isSubmitting} className="rounded-xl px-8">Save Changes</Button>
              </div>
            </form>
          </div>

          {/* Preferences */}
          <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm space-y-5">
            <h3 className="font-bold text-foreground flex items-center gap-2 text-lg tracking-tight">
              <UploadCloud className="w-5 h-5 text-violet-500" /> Preferences
            </h3>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">Default upload Drive</label>
              <select className={selectCls} value={prefs.defaultDriveId} onChange={e => prefs.setPrefs({ defaultDriveId: e.target.value })}>
                <option value="">Auto — Drive with the most free space</option>
                {drives.map(d => <option key={d.id} value={d.id}>{d.email} ({formatSize(Math.max(0, d.total_space - d.used_space))} free)</option>)}
              </select>
              <p className="text-xs text-muted-foreground mt-1.5">Files uploaded with the Upload button will go to this Drive.</p>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-foreground flex items-center gap-2"><LayoutGrid className="w-4 h-4 text-blue-500" /> Default file view</span>
              <div className="flex rounded-full bg-background/60 border border-border/60 p-1">
                {(['list', 'grid'] as const).map(v => (
                  <button key={v} onClick={() => prefs.setPrefs({ viewMode: v })}
                    className={`px-4 py-1.5 rounded-full text-xs font-bold capitalize ${prefs.viewMode === v ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow' : 'text-muted-foreground'}`}>{v}</button>
                ))}
              </div>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm font-medium text-foreground">
                <span className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-500" /> AI photo search & tags</span>
                <span className="block text-xs text-muted-foreground mt-1 font-normal">When on, a small photo thumbnail (never the original) goes to Google Gemini (free) for tags and captions, so searches like "beach photo" work. When off, nothing is sent.</span>
                <span className="block text-xs mt-1 font-normal text-muted-foreground">{aiStatus ? (aiStatus.configured ? `AI is ready · model ${aiStatus.model}` : 'AI key not found on the server — add GEMINI_API_KEY in Vercel and redeploy') : 'Checking AI status…'}</span>
              </span>
              <button role="switch" aria-checked={prefs.aiEnabled} aria-label="AI photo search" onClick={() => prefs.setPrefs({ aiEnabled: !prefs.aiEnabled })}
                className={`w-12 h-7 shrink-0 rounded-full p-1 transition-colors ${prefs.aiEnabled ? 'bg-gradient-to-r from-blue-600 to-violet-600' : 'bg-muted'}`}>
                <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs.aiEnabled ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            {aiStatus?.usage && (
              <div className="rounded-2xl border border-border p-3.5">
                <div className="flex justify-between text-sm font-semibold"><span>AI usage this hour</span><span>{aiStatus.usage.usedHour} / {aiStatus.usage.limitHour}</span></div>
                <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600" style={{ width: `${Math.min(100, aiStatus.usage.usedHour / aiStatus.usage.limitHour * 100)}%` }} /></div>
                <p className="text-xs text-muted-foreground mt-2">{aiStatus.usage.remainingHour} remaining · resets {new Date(aiStatus.usage.resetAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · {aiStatus.usage.usedToday} used today · {aiStatus.usage.totalTagged} photos tagged in total</p>
                <p className="text-[11px] text-muted-foreground mt-1">This is the app limit of 60 photos per hour. Google does not expose the exact remaining Gemini free quota, so it cannot be shown here.</p>
              </div>
            )}
            {prefs.aiEnabled && <BulkAiAnalyze />}
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-foreground flex items-center gap-2"><Bell className="w-4 h-4 text-amber-500" /> Notifications</span>
              <button role="switch" aria-checked={prefs.notifications} onClick={() => toggleNotifications(!prefs.notifications)}
                className={`w-12 h-7 rounded-full p-1 transition-colors ${prefs.notifications ? 'bg-gradient-to-r from-blue-600 to-violet-600' : 'bg-muted'}`}>
                <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs.notifications ? 'translate-x-5' : ''}`} />
              </button>
            </div>
          </div>

          <ViewerAccessCard />

          <div id="auto-backup" className="scroll-mt-24"><AutoBackupCard /></div>

          {/* Security */}
          <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm">
            <h3 className="font-bold text-foreground mb-6 flex items-center gap-2 text-lg tracking-tight">
              <ShieldCheck className="w-5 h-5 text-emerald-500" /> Change Password
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input type="password" placeholder="Current password" value={pw.current} onChange={(e: any) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
              <Input type="password" placeholder="New password (8+)" value={pw.next} onChange={(e: any) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
              <Input type="password" placeholder="Confirm new password" value={pw.confirm} onChange={(e: any) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
            </div>
            {pwMsg && <p className={`mt-3 text-sm font-medium ${pwMsg.ok ? 'text-emerald-600' : 'text-red-500'}`}>{pwMsg.text}</p>}
            <div className="pt-4 flex justify-end">
              <Button onClick={changePassword} isLoading={pwBusy} className="rounded-xl px-8">Change Password</Button>
            </div>
          </div>

          <div className="glass rounded-3xl p-6 sm:p-8 shadow-sm">
            <h3 className="font-bold text-foreground mb-6 flex items-center gap-2 text-lg tracking-tight">
              <Palette className="w-5 h-5 text-purple-500" /> Appearance
            </h3>
            <p className="text-sm font-semibold text-foreground mb-1">UI style</p>
            <p className="text-xs text-muted-foreground mb-3">Try both looks and keep the one you like. Classic is the original design.</p>
            <div className="grid grid-cols-2 gap-4 mb-6">
              {([
                { id: 'classic', label: 'Classic', sub: 'Original design',
                  preview: 'linear-gradient(160deg,#dbe4ff 0%,#c7d2fe 55%,#ddd6fe 100%)',
                  card: 'rgba(255,255,255,.72)', pill: 'linear-gradient(90deg,#2563eb,#7c3aed)' },
                { id: 'soft', label: 'Soft Glass', sub: 'Pastel glass design',
                  preview: 'linear-gradient(160deg,#fdfcff 0%,#e8f0ff 45%,#fceaff 100%)',
                  card: 'rgba(255,255,255,.55)', pill: 'linear-gradient(90deg,#3d5bff,#2b3fe0)' },
              ] as const).map((u) => (
                <button key={u.id} onClick={() => setUiStyle(u.id)} aria-pressed={uiStyle === u.id}
                  className={`p-3 rounded-3xl text-left transition-all border-2 ${
                    uiStyle === u.id ? 'border-blue-500 ring-2 ring-blue-500/25'
                    : 'border-border/50 hover:border-border'}`}>
                  <span className="block h-24 rounded-2xl p-2.5 overflow-hidden" style={{ background: u.preview }}>
                    <span className="block h-3 w-1/2 rounded-full bg-[#141a33]/70 mb-2" />
                    <span className="flex gap-2 mb-2">
                      <span className="block h-9 flex-1 rounded-xl border border-white/80 shadow-sm" style={{ background: u.card }} />
                      <span className="block h-9 flex-1 rounded-xl border border-white/80 shadow-sm" style={{ background: u.card }} />
                    </span>
                    <span className="block h-5 w-2/3 rounded-full shadow" style={{ background: u.pill }} />
                  </span>
                  <span className="mt-2.5 flex items-center justify-between px-1">
                    <span>
                      <span className="block text-sm font-bold text-foreground">{u.label}</span>
                      <span className="block text-[11px] text-muted-foreground">{u.sub}</span>
                    </span>
                    {uiStyle === u.id && <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">Active</span>}
                  </span>
                </button>
              ))}
            </div>
            <p className="text-sm font-semibold text-foreground mb-3">Colour mode</p>
            <div className="grid grid-cols-3 gap-4">
              {(['light', 'dark', 'system'] as const).map((t) => (
                <button key={t} onClick={() => setTheme(t)}
                  className={`px-4 py-4 rounded-2xl text-sm font-semibold capitalize transition-all border-2 flex flex-col items-center justify-center gap-2 ${
                    theme === t ? 'bg-blue-500/10 border-blue-500 text-blue-600 dark:text-blue-400'
                    : 'bg-transparent border-border/50 text-muted-foreground hover:border-border hover:bg-muted/50'}`}>
                  <div className={`w-8 h-8 rounded-full mb-1 ${t === 'light' ? 'bg-white border border-gray-200' : t === 'dark' ? 'bg-gray-900 border border-gray-700' : 'bg-gradient-to-br from-white to-gray-900 border border-gray-400'}`} />
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
