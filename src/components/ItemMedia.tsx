import React from 'react';
import {
  Armchair,
  LampCeiling,
  Layers,
  Sparkles,
  Tent,
  UtensilsCrossed,
} from 'lucide-react';

interface ItemMediaProps {
  src?: string;
  alt: string;
  categoryId?: string;
  className?: string;
  iconSize?: number;
}

/**
 * Renders a crisp studio photo when available, or a cohesive architectural
 * tent-house emblem when no custom photo is attached (never shows a broken image).
 */
export const ItemMedia: React.FC<ItemMediaProps> = ({
  src,
  alt,
  categoryId,
  className = '',
  iconSize = 36,
}) => {
  if (src && src.trim().length > 0) {
    const fit = src.includes('/chair-') ? 'cutout' : src.endsWith('.svg') ? 'w-full h-full object-contain' : 'w-full h-full object-cover';
    return (
      <img
        src={src}
        alt={alt}
        className={`${fit} ${className}`}
        loading="lazy"
      />
    );
  }

  const preset = (() => {
    switch (categoryId) {
      case 'cat-tents':
        return {
          Icon: Tent,
          bg: 'from-[#F4F6F9] to-[#E9EEF4]',
          accent: 'text-[#173E34]',
          ring: 'border-[#DDE3DC]',
          tag: 'Canopy',
        };
      case 'cat-tables':
        return {
          Icon: Layers,
          bg: 'from-[#F8F5F0] to-[#EFEAE0]',
          accent: 'text-[#235945]',
          ring: 'border-[#E2D9CB]',
          tag: 'Banquet',
        };
      case 'cat-lighting':
        return {
          Icon: LampCeiling,
          bg: 'from-[#FBF6EB] to-[#F3E9D2]',
          accent: 'text-[#8C6214]',
          ring: 'border-[#E8D8B5]',
          tag: 'Ambient',
        };
      case 'cat-catering':
        return {
          Icon: UtensilsCrossed,
          bg: 'from-[#F5F7F7] to-[#E6ECEC]',
          accent: 'text-[#0F766E]',
          ring: 'border-[#D0DFDF]',
          tag: 'Catering',
        };
      case 'cat-stage':
        return {
          Icon: Sparkles,
          bg: 'from-[#F6F4F9] to-[#EAE5F0]',
          accent: 'text-[#356B55]',
          ring: 'border-[#D9D1E4]',
          tag: 'Stage',
        };
      default:
        return {
          Icon: Armchair,
          bg: 'from-[#FBF9F4] to-[#F0EBE2]',
          accent: 'text-[#173E34]',
          ring: 'border-[#E2DBD0]',
          tag: 'Event',
        };
    }
  })();

  const { Icon } = preset;

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${preset.bg} flex flex-col items-center justify-center p-3 select-none ${className}`}
      aria-label={alt}
    >
      <div
        className={`rounded-2xl bg-white/85 border ${preset.ring} p-3 shadow-xs ${preset.accent}`}
      >
        <Icon style={{ width: iconSize, height: iconSize }} strokeWidth={1.6} />
      </div>
      <span className="mt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#5B6A62]/80">
        {preset.tag}
      </span>
    </div>
  );
};
