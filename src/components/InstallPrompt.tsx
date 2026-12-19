import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

export function InstallPrompt() {
  const [deferred, setDeferred] = useState<any>(null);
  const [showIos, setShowIos] = useState(false);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem('mch-install-dismissed') === '1');

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
    if (standalone || dismissed) return;
    const onPrompt = (e: any) => { e.preventDefault(); setDeferred(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIos) setShowIos(true);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [dismissed]);

  if (dismissed || (!deferred && !showIos)) return null;
  const close = () => { localStorage.setItem('mch-install-dismissed', '1'); setDismissed(true); };
  const install = async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    setDeferred(null); close();
  };
  return (
    <div className="fixed left-3 right-3 bottom-24 z-50 sm:left-auto sm:right-5 sm:max-w-sm rounded-3xl border border-white/50 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl shadow-2xl p-4 flex items-center gap-3" role="dialog" aria-label="Install MyCloudHub">
      <img src="/icons/icon-192.png" alt="" className="w-12 h-12 rounded-2xl" />
      <div className="flex-1 min-w-0">
        <p className="font-bold text-slate-900 dark:text-white">Install MyCloudHub</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{showIos && !deferred ? 'Tap the Share button, then "Add to Home Screen"' : 'Works like an app on your phone, opens from the home screen'}</p>
      </div>
      {deferred && <button onClick={install} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-semibold px-4 py-2.5"><Download size={16} /> Install</button>}
      <button onClick={close} aria-label="Dismiss" className="shrink-0 p-1.5 text-slate-400"><X size={18} /></button>
    </div>
  );
}
