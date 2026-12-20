/**
 * Animated logo splash / loading screen.
 *
 * The styles live inline in index.html (class prefix `mch-splash`) so the
 * same splash paints instantly before the JS bundle loads; React then swaps
 * in this component for the in-app loading states with no visual jump.
 * Keep this markup in sync with the splash markup in index.html.
 * Transform/opacity-only CSS animation, reduced-motion respected in CSS,
 * and it never blocks: callers render it only while their loading flag is on.
 */
export function LogoSplash({ note = 'Loading your cloud…' }: { note?: string }) {
  return (
    <div className="mch-splash" role="status" aria-label="Loading MyCloudHub">
      <div className="mch-splash-glow mch-splash-glow-a" />
      <div className="mch-splash-glow mch-splash-glow-b" />
      <div className="mch-splash-stage">
        <div className="mch-splash-logo-wrap">
          <div className="mch-splash-halo" />
          <div className="mch-splash-ring" />
          <div className="mch-splash-ring mch-splash-ring-2" />
          <div className="mch-splash-logo">
            <img src="/logo-icon.png" alt="" draggable={false} />
            <div className="mch-splash-shine" />
          </div>
        </div>
        <div className="mch-splash-shadow" />
        <p className="mch-splash-name">
          MyCloud<span className="mch-hub">Hub</span>
        </p>
        <p className="mch-splash-tag">Store &middot; Sync &middot; Access Anywhere</p>
        <div className="mch-splash-bar">
          <div className="mch-splash-bar-fill" />
        </div>
        <p className="mch-splash-note">{note}</p>
      </div>
    </div>
  );
}
