import { useState, useEffect } from 'react';
import { Menu, Search, Moon, Sun, Bell } from 'lucide-react';
import { useThemeStore } from '../../store/themeStore';
import { useAuthStore } from '../../store/authStore';
import { Input } from '../ui/Input';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Link } from 'react-router-dom';
import { GlobalSearch } from '../dashboard/GlobalSearch';
import { Logo } from '../ui/Logo';
import { useNotificationStore } from '../../store/notificationStore';
import { Trash2, BellOff } from 'lucide-react';

interface TopbarProps {
  setSidebarOpen: (isOpen: boolean) => void;
}

export function Topbar({ setSidebarOpen }: TopbarProps) {
  const { theme, setTheme } = useThemeStore();
  const { user } = useAuthStore();
  const [searchOpen, setSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const notifications = useNotificationStore(s => s.items);
  const unread = notifications.filter(n => !n.read).length;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      <header className="h-16 glass-strong !border-x-0 !border-t-0 flex items-center justify-between px-3 lg:px-8 gap-1 z-10 sticky top-0">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden"
          >
            <Menu className="w-5 h-5" />
          </Button>
          
          <Link to="/" className="flex md:hidden items-center" aria-label="MyCloudHub home">
            <Logo size="sm" />
          </Link>
          <div className="hidden md:block max-w-md w-full" onClick={() => setSearchOpen(true)}>
            <div className="relative cursor-pointer group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
              </div>
              <div className="block w-full pl-10 pr-3 py-2 border border-border/50 rounded-lg leading-5 bg-muted/50 text-muted-foreground sm:text-sm transition-colors group-hover:bg-muted group-hover:border-border/80">
                Search files, folders...
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSearchOpen(true)}
            className="md:hidden text-muted-foreground"
          >
            <Search className="w-5 h-5" />
          </Button>

          <div className="relative">
            <Button variant="ghost" size="icon" aria-label="Notifications" aria-expanded={bellOpen}
              onClick={() => { setBellOpen(o => !o); if (!bellOpen) setTimeout(() => useNotificationStore.getState().markAllRead(), 600); }}
              className="text-muted-foreground relative">
              <Bell className="w-5 h-5" />
              {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">{unread > 9 ? '9+' : unread}</span>}
            </Button>
            {bellOpen && <>
              <div className="fixed inset-0 z-40" onClick={() => setBellOpen(false)} />
              <div className="fixed right-3 top-[4.25rem] z-50 w-80 max-w-[calc(100vw-1.5rem)] bg-card border border-border rounded-3xl shadow-2xl overflow-hidden text-left">
                <div className="flex items-center justify-between px-4 py-3 border-b border-border/50">
                  <p className="font-extrabold text-sm text-foreground">Notifications</p>
                  {notifications.length > 0 && <button onClick={() => useNotificationStore.getState().clear()} className="text-xs font-semibold text-red-500 flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Clear all</button>}
                </div>
                <div className="max-h-[60vh] overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="py-10 flex flex-col items-center gap-2 text-muted-foreground"><BellOff className="w-6 h-6" /><p className="text-sm">No notifications yet</p><p className="text-[11px] px-6 text-center">Upload and download updates will appear here.</p></div>
                  ) : notifications.map(n => (
                    <div key={n.id} className={`px-4 py-3 border-b border-border/30 ${n.read ? 'opacity-70' : ''}`}>
                      <p className="text-sm font-bold text-foreground flex items-center gap-2">{!n.read && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}{n.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 break-words">{n.body}</p>
                      <p className="text-[10px] text-muted-foreground mt-1">{new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>}
          </div>
          
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="text-muted-foreground"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </Button>
          
          <div className="ml-2 pl-2 border-l border-border flex items-center gap-3">
            <Link to="/profile">
              <Avatar
                fallback={user?.name?.charAt(0) || 'U'}
                src={user?.avatar || undefined}
                alt={user?.name || 'Profile'}
                className="w-8 h-8 cursor-pointer ring-2 ring-transparent hover:ring-primary transition-all"
              />
            </Link>
          </div>
        </div>
      </header>

      <GlobalSearch isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
