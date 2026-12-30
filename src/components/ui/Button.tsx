import { ButtonHTMLAttributes, forwardRef } from 'react';
import { cn } from '../../lib/utils';
import { motion, HTMLMotionProps } from 'motion/react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'default' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'destructive';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  isLoading?: boolean;
}

// Omit conflicting props from motion
type MotionButtonProps = Omit<HTMLMotionProps<"button">, keyof ButtonProps> & ButtonProps;

export const Button = forwardRef<HTMLButtonElement, MotionButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, children, ...props }, ref) => {
    const variants = {
      primary: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:opacity-95 shadow-lg shadow-indigo-500/25 border-0',
      default: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:opacity-95 shadow-lg shadow-indigo-500/25 border-0',
      secondary: 'glass text-foreground hover:opacity-90',
      outline: 'glass text-foreground hover:opacity-90',
      ghost: 'bg-transparent hover:bg-muted text-foreground',
      danger: 'bg-red-500/10 text-red-600 hover:bg-red-500/20 dark:bg-red-500/20 dark:text-red-400 dark:hover:bg-red-500/30',
      destructive: 'bg-destructive text-destructive-foreground hover:opacity-90 shadow-sm',
    };

    const sizes = {
      sm: 'tap44 h-9 px-3.5 text-xs',
      md: 'h-10 px-4 py-2 text-sm',
      lg: 'h-12 px-6 text-base',
      icon: 'tap44 h-10 w-10 p-2',
    };

    return (
      <motion.button
        ref={ref}
        whileTap={{ scale: 0.97 }} whileHover={{ y: -1 }} transition={{ type: "spring", stiffness: 500, damping: 30 }}
        className={cn(
          'inline-flex items-center justify-center rounded-2xl font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {isLoading ? (
          <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : null}
        {children}
      </motion.button>
    );
  }
);

Button.displayName = 'Button';
