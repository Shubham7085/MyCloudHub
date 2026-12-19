import { cn } from '../../lib/utils';

/**
 * MyCloudHub logo — Shubham's uploaded cloud-folder mark (transparent PNG,
 * black background removed) + wordmark. "MyCloud" is dark navy in light
 * mode and white in dark mode; "Hub" keeps the blue→violet gradient in
 * both. To replace the logo later, swap public/logo-icon.png.
 */
export function Logo({ size = 'md', tagline = false, className }: {
  size?: 'sm' | 'md' | 'lg';
  tagline?: boolean;
  className?: string;
}) {
  const iconH = size === 'lg' ? 'h-16' : size === 'sm' ? 'h-7' : 'h-10';
  const text = size === 'lg' ? 'text-4xl' : size === 'sm' ? 'text-base' : 'text-xl';
  return (
    <span className={cn('inline-flex flex-col', tagline ? 'items-center' : 'items-start', className)}>
      <span className="inline-flex items-center gap-2">
        <img src="/logo-icon.png" alt="" aria-hidden className={cn(iconH, 'aspect-square rounded-[22%] object-cover shrink-0 select-none shadow-sm')} draggable={false} />
        <span className={cn(text, 'font-extrabold tracking-tight leading-none whitespace-nowrap')}>
          <span className="text-[#0a1e5e] dark:text-white">MyCloud</span>
          <span className="bg-gradient-to-r from-blue-500 via-indigo-500 to-fuchsia-500 bg-clip-text text-transparent">Hub</span>
        </span>
      </span>
      {tagline && (
        <span className="mt-2 flex items-center gap-3 text-[11px] sm:text-xs font-semibold tracking-[0.18em] uppercase text-[#16307a] dark:text-blue-200/80">
          <span className="h-px w-8 bg-gradient-to-r from-transparent to-blue-500" />
          Store · Sync · Access Anywhere
          <span className="h-px w-8 bg-gradient-to-r from-fuchsia-500 to-transparent" />
        </span>
      )}
    </span>
  );
}
