import React from 'react';
import { cn } from '@/lib/utils';

interface ContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: React.ElementType;
  className?: string;
  children: React.ReactNode;
}

export function Container({
  as: Component = 'div',
  className,
  children,
  ...props
}: ContainerProps) {
  return (
    <Component
      className={cn(
        'mx-auto w-full max-w-[1380px] 2xl:max-w-[1560px] min-[2200px]:max-w-[1680px] px-5 sm:px-8 md:px-12 lg:px-16',
        className
      )}
      {...props}
    >
      {children}
    </Component>
  );
}
