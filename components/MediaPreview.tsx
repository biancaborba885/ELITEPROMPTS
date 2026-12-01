'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { MediaType } from '@/lib/prompts-seed';

interface MediaPreviewProps {
  src?: string;
  alt: string;
  mediaType?: MediaType;
  className?: string;
  sizes?: string;
  priority?: boolean;
  adaptiveOrientation?: boolean;
  onOrientationDetected?: (orientation: 'vertical' | 'horizontal') => void;
}

function isSafeMediaSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/images/')) {
    return true;
  }
  if (trimmed.startsWith('blob:')) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed) ||
    /^data:video\/(mp4|webm|ogg|quicktime);base64,/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export function MediaPreview({
  src,
  alt,
  mediaType,
  className = '',
  sizes = '(max-width: 768px) 50vw, 25vw',
  priority = false,
  adaptiveOrientation = false,
  onOrientationDetected,
}: MediaPreviewProps) {
  const [failed, setFailed] = useState(false);
  const [aspectRatioValue, setAspectRatioValue] = useState<string>('9 / 16');
  const safeSrc = src && isSafeMediaSrc(src) ? src : undefined;

  const isVideo =
    mediaType === 'video' ||
    (safeSrc
      ? /\.(mp4|webm|mov|ogv)(\?|$)/i.test(safeSrc) ||
        safeSrc.startsWith('data:video/')
      : false);

  const handleDimensions = (width: number, height: number) => {
    if (!width || !height) return;
    if (width > height) {
      const clampedRatio = Math.min(2.2, Math.max(1.2, width / height));
      setAspectRatioValue(`${clampedRatio.toFixed(3)} / 1`);
      onOrientationDetected?.('horizontal');
    } else {
      setAspectRatioValue('9 / 16');
      onOrientationDetected?.('vertical');
    }
  };

  if (!safeSrc || failed) {
    return (
      <div
        style={adaptiveOrientation ? { aspectRatio: aspectRatioValue } : undefined}
        className={`w-full ${adaptiveOrientation ? '' : 'h-full'} flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1d1719] via-[#121011] to-[#0a090a] text-[#9b9698] p-4 text-center ${className}`}
      >
        <ImageOff className="w-6 h-6 text-[#f12b3d]/70" />
        <span className="text-xs font-medium line-clamp-2">{alt}</span>
      </div>
    );
  }

  if (adaptiveOrientation) {
    return (
      <div
        style={{ aspectRatio: aspectRatioValue }}
        className="relative w-full overflow-hidden bg-[#1a1618]"
      >
        {isVideo ? (
          <video
            src={safeSrc}
            muted
            loop
            autoPlay
            playsInline
            controls
            onLoadedMetadata={(e) =>
              handleDimensions(
                e.currentTarget.videoWidth,
                e.currentTarget.videoHeight
              )
            }
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover ${className}`}
          />
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={safeSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            onLoad={(e) =>
              handleDimensions(
                e.currentTarget.naturalWidth,
                e.currentTarget.naturalHeight
              )
            }
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover ${className}`}
          />
        )}
      </div>
    );
  }

  if (isVideo) {
    return (
      <video
        src={safeSrc}
        muted
        loop
        autoPlay
        playsInline
        controls
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  const isDynamicUpload =
    safeSrc.startsWith('/api/media/') ||
    safeSrc.startsWith('blob:') ||
    safeSrc.startsWith('data:') ||
    safeSrc.startsWith('https://') ||
    safeSrc.startsWith('http://');

  if (isDynamicUpload) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={safeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return (
    <Image
      src={safeSrc}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
