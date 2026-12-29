import React from 'react';
import { cn } from '@/lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'teal' | 'subtle' | 'accent' | 'dark';
  children: React.ReactNode;
}

export function Badge({
  variant = 'teal',
  className,
  children,
  ...props
}: BadgeProps) {
  const baseStyles =
    'inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium tracking-wide rounded-full transition-colors duration-200';

  const variants = {
    teal: 'bg-[#0EA5B7]/10 text-[#094860] border border-[#0EA5B7]/20',
    subtle: 'bg-[#F2F8FA] text-[#4C6670] border border-[#D7E7ED]',
    accent: 'bg-[#38BDF8]/15 text-[#073649] border border-[#38BDF8]/40',
    dark: 'bg-[#062C3C] text-white border border-white/10',
  };

  return (
    <span className={cn(baseStyles, variants[variant], className)} {...props}>
      {children}
    </span>
  );
}
