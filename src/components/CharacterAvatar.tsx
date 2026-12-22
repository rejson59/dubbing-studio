import React, { useState } from 'react';
import { resolveCharacterAvatarUrl } from '../lib/avatarStore';

interface CharacterAvatarProps {
  name: string;
  characterKey?: string | null;
  color: string;
  avatarUrl?: string;
  customAvatars?: Record<string, string>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  rounded?: 'md' | 'lg' | 'xl' | 'full';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[9px]',
  sm: 'h-8 w-8 text-[10px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-16 w-16 text-lg',
};

const ROUNDED_CLASSES: Record<NonNullable<CharacterAvatarProps['rounded']>, string> = {
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  full: 'rounded-full',
};

function getInitials(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '??';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export const CharacterAvatar: React.FC<CharacterAvatarProps> = ({
  name,
  characterKey,
  color,
  avatarUrl,
  customAvatars,
  size = 'md',
  rounded = 'xl',
  className = '',
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = resolveCharacterAvatarUrl(characterKey ?? name, avatarUrl, customAvatars);
  const showImage = Boolean(resolvedSrc && failedSrc !== resolvedSrc);

  return (
    <div
      className={`relative shrink-0 overflow-hidden select-none ${SIZE_CLASSES[size]} ${ROUNDED_CLASSES[rounded]} ${className}`}
      style={{
        background: `radial-gradient(circle at 30% 25%, ${color}55, #14080c 82%)`,
        border: `1.5px solid ${color}88`,
        boxShadow: `0 0 12px ${color}26`,
      }}
      title={name}
    >
      {showImage ? (
        <img
          src={resolvedSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(resolvedSrc ?? null)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center font-display font-bold tracking-wider text-white/95 drop-shadow">
          {getInitials(name)}
        </div>
      )}
    </div>
  );
};
