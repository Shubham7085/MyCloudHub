import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { useToastStore } from '../../store/toastStore';

export function Toasts() {
  const { toasts, dismiss, dialog, closeDialog } = useToastStore();
  const [input, setInput] = useState('');
  // A new/closed dialog must never inherit the previous prompt's text.
  useEffect(() => { setInput(''); }, [dialog]);
  return (
    <>
      <div className="fixed left-1/2 -translate-x-1/2 bottom-28 md:bottom-8 z-[120] flex flex-col items-center gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none">
        <AnimatePresence>
          {toasts.map(t => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              className="glass-strong pointer-events-auto flex items-start gap-2.5 rounded-2xl px-4 py-3 shadow-2xl w-full">
              {t.kind === 'success' ? <CheckCircle2 className="mi-pop w-5 h-5 text-emerald-500 shrink-0" />
                : t.kind === 'error' ? <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
                : <Info className="w-5 h-5 text-blue-500 shrink-0" />}
              <p className="flex-1 text-sm font-semibold text-foreground leading-snug">{t.text}</p>
              <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="tap44 text-muted-foreground shrink-0 -m-1 p-1"><X className="w-4 h-4" /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {dialog && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[130] bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
            onClick={() => { closeDialog(dialog.kind === 'confirm' ? false : null); setInput(''); }}>
            <motion.div initial={{ y: 40, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 24, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 340, damping: 30 }}
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.55 }}
              onDragEnd={(_, info) => { if (info.offset.y > 80 || info.velocity.y > 500) { closeDialog(dialog.kind === 'confirm' ? false : null); setInput(''); } }}
              className="glass-strong rounded-[1.75rem] p-6 w-full max-w-sm shadow-2xl" onClick={e => e.stopPropagation()}>
              <div aria-hidden className="mx-auto -mt-2 mb-3 h-1.5 w-10 rounded-full bg-foreground/20 sm:hidden" />
              <h3 className="text-base font-extrabold text-foreground leading-snug break-words">{dialog.title}</h3>
              {dialog.body && <p className="text-sm text-muted-foreground mt-1.5 font-medium">{dialog.body}</p>}
              {dialog.kind === 'prompt' && (
                <input autoFocus value={input} onChange={e => setInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && input.trim()) { closeDialog(input.trim()); setInput(''); } }}
                  placeholder={dialog.placeholder}
                  className="mt-4 w-full h-11 rounded-xl bg-background/70 border border-border/60 px-3 text-sm font-medium text-foreground outline-none focus:border-blue-500" />
              )}
              <div className="mt-5 flex gap-2.5">
                <button onClick={() => { closeDialog(dialog.kind === 'confirm' ? false : null); setInput(''); }}
                  className="flex-1 h-11 rounded-full glass text-sm font-bold text-foreground">Cancel</button>
                <button onClick={() => { closeDialog(dialog.kind === 'confirm' ? true : (input.trim() || null)); setInput(''); }}
                  className={`flex-1 h-11 rounded-full text-white text-sm font-bold shadow-lg ${dialog.destructive ? 'bg-gradient-to-r from-red-500 to-red-600 shadow-red-500/25' : 'bg-gradient-to-r from-blue-600 to-violet-600 shadow-indigo-500/25'}`}>
                  {dialog.confirmLabel || 'Confirm'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
