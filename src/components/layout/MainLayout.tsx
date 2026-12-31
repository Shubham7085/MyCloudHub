import { useEffect, useRef, useState } from 'react';
import { Outlet, useNavigate, NavLink } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { motion } from 'motion/react';
import { Plus, Home, Folder, BarChart3, User, CloudUpload } from 'lucide-react';
import { Button } from '../ui/Button';
import { useDriveStore } from '../../store/driveStore';
import { useUploadStore } from '../../store/uploadStore';
import { usePrefsStore } from '../../store/prefsStore';
import { Toasts } from '../ui/Toasts';

export function MainLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { drives, fetchDrives } = useDriveStore();
  const navigate = useNavigate();
  const fabFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchDrives();
  }, [fetchDrives]);

  // Stack recede: when a sheet/modal ([data-mi-sheet]) is open, the page
  // behind scales to 0.92 and dims, iOS-style.
  useEffect(() => {
    const sync = () => document.body.classList.toggle('mi-sheet-open', !!document.querySelector('[data-mi-sheet]'));
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { childList: true, subtree: true });
    sync();
    return () => { obs.disconnect(); document.body.classList.remove('mi-sheet-open'); };
  }, []);

  const handleFabClick = () => {
    if (drives.length === 0) {
      navigate('/drives');
      return;
    }
    fabFileInputRef.current?.click();
  };

  const handleFabFilesSelected = (e: import('react').ChangeEvent<HTMLInputElement>) => {
    const prefId = usePrefsStore.getState().defaultDriveId;
    const driveId = (prefId && drives.some(d => d.id === prefId)) ? prefId
      : [...drives].sort((a,b)=>((b.total_space||0)-(b.used_space||0))-((a.total_space||0)-(a.used_space||0)))[0]?.id;
    if (!driveId) return;
    useUploadStore.getState().addTasks(Array.from(e.target.files || []) as File[], driveId, 'root');
    e.target.value = '';
  };

  return (
    <div className="relative flex h-screen overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -top-32 -left-24 w-96 h-96 rounded-full bg-blue-400/30 dark:bg-blue-600/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute top-1/3 -right-32 w-[26rem] h-[26rem] rounded-full bg-violet-400/30 dark:bg-violet-600/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 left-1/3 w-96 h-96 rounded-full bg-pink-300/25 dark:bg-fuchsia-600/10 blur-3xl" />
      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />
      
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative">
        <Topbar setSidebarOpen={setSidebarOpen} />
        
        <main className="mi-recede flex-1 overflow-y-auto px-4 pt-4 pb-32 md:p-8 custom-scrollbar">
          {/* No wait-mode: the new page enters immediately on tap instead
              of waiting for the old page to fade out first. */}
          <motion.div
            key={window.location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }}
          >
            <Outlet />
          </motion.div>
        </main>
        <Toasts />
        
        {/* Mobile bottom navigation — mockup layout, center + uploads */}
        <input ref={fabFileInputRef} type="file" multiple className="hidden" onChange={handleFabFilesSelected} />
        <nav className="md:hidden fixed bottom-4 inset-x-4 z-30 glass-strong float-nav rounded-[2rem] pb-[env(safe-area-inset-bottom)]">
          <div className="grid grid-cols-5 items-end px-2 pt-2 pb-1.5">
            {[
              { icon: Home, label: 'Home', path: '/' },
              { icon: Folder, label: 'Files', path: '/files' },
            ].map(item => (
              <NavLink key={item.path} to={item.path} className={({ isActive }) => `mi-nav relative flex flex-col items-center gap-0.5 py-1 text-xs font-semibold ${isActive ? 'mi-active text-indigo-600 dark:text-indigo-300' : 'text-muted-foreground'}`}>
                {({ isActive }) => (<>
                  {isActive && <motion.span layoutId="mi-nav-pill" className="mi-nav-pill" transition={{ type: 'spring', bounce: 0.18, duration: 0.3 }} />}
                  <item.icon className="relative w-6 h-6" /><span className="relative">{item.label}</span><span className="mi-dot relative" />
                </>)}
              </NavLink>
            ))}
            <div className="flex flex-col items-center">
              <button onClick={handleFabClick} aria-label={drives.length === 0 ? 'Connect a drive' : 'Upload files'}
                className="-mt-9 h-14 w-14 rounded-full bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-white shadow-xl shadow-indigo-500/50 ring-1 ring-white/50 flex items-center justify-center active:scale-90 transition-transform border-4 border-white/70 dark:border-white/20">
                <Plus className="w-7 h-7" />
              </button>
              <span className="text-xs font-semibold text-muted-foreground mt-0.5">Upload</span>
            </div>
            {[
              { icon: BarChart3, label: 'Analytics', path: '/analytics' },
              { icon: User, label: 'Profile', path: '/profile' },
            ].map(item => (
              <NavLink key={item.path} to={item.path} className={({ isActive }) => `mi-nav relative flex flex-col items-center gap-0.5 py-1 text-xs font-semibold ${isActive ? 'mi-active text-indigo-600 dark:text-indigo-300' : 'text-muted-foreground'}`}>
                {({ isActive }) => (<>
                  {isActive && <motion.span layoutId="mi-nav-pill" className="mi-nav-pill" transition={{ type: 'spring', bounce: 0.18, duration: 0.3 }} />}
                  <item.icon className="relative w-6 h-6" /><span className="relative">{item.label}</span><span className="mi-dot relative" />
                </>)}
              </NavLink>
            ))}
          </div>
        </nav>
        {/* Desktop upload pill */}
        <div className="hidden md:block fixed bottom-6 right-6 z-20">
          <Button onClick={handleFabClick} className="h-12 rounded-full px-5 shadow-xl shadow-indigo-500/30 bg-gradient-to-r from-blue-600 to-violet-600 hover:opacity-95 text-white border-0 gap-2">
            <CloudUpload className="w-5 h-5" /> Upload
          </Button>
        </div>
      </div>
    </div>
  );
}
