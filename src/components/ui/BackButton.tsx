import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

// Visible back arrow: returns to the previous screen in history
// (not always Home). Falls back to Home only on a direct deep-link
// where there is no in-app history to go back to.
export function BackButton({ fallback = '/', onBack, label = 'Back' }: {
  fallback?: string;
  onBack?: () => void;
  label?: string;
}) {
  const navigate = useNavigate();
  const handleBack = () => {
    if (onBack) { onBack(); return; }
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate(fallback);
  };
  return (
    <button
      onClick={handleBack}
      aria-label={label}
      className="inline-flex items-center gap-1.5 h-10 pl-2.5 pr-3.5 rounded-full bg-card border border-border/60 shadow-sm text-sm font-semibold text-foreground hover:shadow active:scale-95 transition-all shrink-0"
    >
      <ArrowLeft className="w-5 h-5" />
      {label}
    </button>
  );
}
