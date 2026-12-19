import { NavLink } from 'react-router-dom';
import { 
  Home, 
  Folder, 
  Clock, 
  Star, 
  Trash2, 
  Settings, 
  Activity, 
  HardDrive,
  Lock,
  Images
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { Logo } from '../ui/Logo';
import { motion } from 'motion/react';

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}

export function Sidebar({ isOpen, setIsOpen }: SidebarProps) {
  const navItems = [
    { icon: Home, label: 'Dashboard', path: '/' },
    { icon: Folder, label: 'All Files', path: '/files' },
    { icon: Clock, label: 'Recent', path: '/recent' },
    { icon: Star, label: 'Starred', path: '/starred' },
    { icon: HardDrive, label: 'Connected Drives', path: '/drives' },
    { icon: Activity, label: 'Analytics', path: '/analytics' },
    { icon: Trash2, label: 'Trash', path: '/trash' },
    { icon: Lock, label: 'Private Vault', path: '/vault' },
    { icon: Images, label: 'Albums', path: '/albums' },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-20 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Sidebar Content */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 w-64 transform glass-strong !border-y-0 !border-l-0 transition-transform duration-300 ease-in-out lg:translate-x-0 lg:static lg:inset-0",
          isOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center h-16 border-b border-[var(--sidebar-border)] px-6">
          <Logo size="sm" />
        </div>

        <div className="px-4 py-6 space-y-1 overflow-y-auto h-[calc(100vh-4rem)] custom-scrollbar">
          <div className="mb-4 px-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Main</h3>
          </div>
          
          {navItems.slice(0, 6).map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => setIsOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-200 font-medium text-sm group relative",
                  isActive
                    ? "bg-primary/5 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.div 
                      layoutId="active-nav"
                      className="absolute left-0 w-1 h-5 bg-primary rounded-r-full"
                      initial={false}
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  )}
                  <item.icon className={cn("w-4 h-4", isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground transition-colors")} />
                  {item.label}
                </>
              )}
            </NavLink>
          ))}

          <div className="pt-6 mt-6 mb-4 px-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Settings</h3>
          </div>

          {[...navItems.slice(6), { icon: Settings, label: 'Settings', path: '/settings' }].map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => setIsOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-200 font-medium text-sm group relative",
                  isActive
                    ? "bg-primary/5 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.div 
                      layoutId="active-nav"
                      className="absolute left-0 w-1 h-5 bg-primary rounded-r-full"
                      initial={false}
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  )}
                  <item.icon className={cn("w-4 h-4", isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground transition-colors")} />
                  {item.label}
                </>
              )}
            </NavLink>
          ))}
                  </div>
      </aside>
    </>
  );
}
