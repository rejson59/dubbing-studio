import React, { useState } from 'react';
import { resolveCharacterAvatarUrl } from '../lib/avatarStore';

interface CharacterAvatarProps {
  name: string;
  characterKey?: string | null;
  color: string;
  avatarUrl?: string;
  customAvatars?: Record<string, string>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  rounded?: 'md' | 'lg' | 'xl' | '2xl' | 'full';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[12px]',
  sm: 'h-8 w-8 text-[12px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-16 w-16 text-lg',
  '2xl': 'h-20 w-20 text-2xl',
  '3xl': 'h-24 w-24 text-3xl',
};

const ROUNDED_CLASSES: Record<NonNullable<CharacterAvatarProps['rounded']>, string> = {
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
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

/** Round portrait for lists and filters — wiki photo when known, initials otherwise. */
export const CharacterThumb: React.FC<{
  name: string;
  color: string;
  avatarUrl?: string;
  characterKey?: string;
  size?: 'xs' | 'sm';
}> = ({ name, color, avatarUrl, characterKey, size = 'xs' }) => (
  <CharacterAvatar
    name={name}
    characterKey={characterKey ?? name}
    color={color}
    avatarUrl={avatarUrl}
    size={size}
    rounded="full"
  />
);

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
        background: `radial-gradient(circle at 30% 25%, ${color}55, #141418 82%)`,
        border: `1.5px solid ${color}88`,
        boxShadow: `0 0 14px ${color}2e`,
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

interface CharacterPortraitBannerProps {
  name: string;
  characterKey?: string | null;
  color: string;
  avatarUrl?: string;
  customAvatars?: Record<string, string>;
  objectPositionClass?: string;
  className?: string;
  imageClassName?: string;
  topLeft?: React.ReactNode;
  topRight?: React.ReactNode;
  bottomContent?: React.ReactNode;
  onClick?: () => void;
  title?: string;
}

export const CharacterPortraitBanner: React.FC<CharacterPortraitBannerProps> = ({
  name,
  characterKey,
  color,
  avatarUrl,
  customAvatars,
  objectPositionClass = 'object-[50%_20%]',
  className = '',
  imageClassName = '',
  topLeft,
  topRight,
  bottomContent,
  onClick,
  title,
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = resolveCharacterAvatarUrl(characterKey ?? name, avatarUrl, customAvatars);
  const showImage = Boolean(resolvedSrc && failedSrc !== resolvedSrc);

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      title={title}
      className={`group relative overflow-hidden select-none ${onClick ? 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent)]' : ''} ${className}`}
      style={{
        background: `radial-gradient(circle at 50% 25%, ${color}55, #141418 82%)`,
      }}
    >
      {/* Ambient accent bar */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-1"
        style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
      />

      {showImage ? (
        <img
          src={resolvedSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(resolvedSrc ?? null)}
          className={`h-full w-full object-cover ${objectPositionClass} transition-transform duration-300 ${onClick ? 'group-hover:scale-105' : ''} ${imageClassName}`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center font-display text-5xl font-bold tracking-widest text-white/30">
          {getInitials(name)}
        </div>
      )}

      {/* Cinema vignette for legible overlay text */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11,5,8,0.45) 0%, rgba(11,5,8,0.0) 34%, rgba(11,5,8,0.28) 58%, rgba(17,8,11,0.94) 100%)',
        }}
      />

      {topLeft && <div className="absolute left-2.5 top-2.5 z-20 flex items-center gap-1.5">{topLeft}</div>}
      {topRight && <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">{topRight}</div>}
      {bottomContent && <div className="absolute inset-x-0 bottom-0 z-20 p-3">{bottomContent}</div>}
    </div>
  );
};
