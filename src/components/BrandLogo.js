import React from 'react';

export default function BrandLogo({ size = 'md', variant = 'compact' }) {
  const logoSrc = `${process.env.PUBLIC_URL || ''}/logo.png`;

  if (variant === 'full' || size === 'lg') {
    return (
      <img
        src={logoSrc}
        alt="Vision2Print — Turning your vision into physical products."
        className="h-24 sm:h-32 w-auto max-w-full object-contain select-none"
      />
    );
  }

  const sizeClasses =
    size === 'sm'
      ? 'h-14 sm:h-16 w-auto max-w-none object-contain select-none'
      : 'h-16 sm:h-20 w-auto max-w-[205px] sm:max-w-none object-contain select-none';

  return (
    <img
      src={logoSrc}
      alt="Vision2Print — Turning your vision into physical products."
      className={sizeClasses}
    />
  );
}
