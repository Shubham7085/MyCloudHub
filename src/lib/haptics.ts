// Light haptic feedback for important moments only (upload complete,
// delete, select-all, long-press). No-op where unsupported (iOS Safari,
// desktop) and never throws.
export const haptic = (pattern: number | number[] = 12) => {
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
};
