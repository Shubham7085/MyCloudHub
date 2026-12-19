import { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export function Skeleton({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mi-skeleton animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  );
}
