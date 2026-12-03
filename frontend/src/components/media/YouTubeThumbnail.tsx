"use client";

import Image from "next/image";
import { useState } from "react";

interface YouTubeThumbnailProps {
  videoId: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

export function YouTubeThumbnail({
  videoId,
  alt,
  className = "object-cover object-center",
  priority = false,
}: YouTubeThumbnailProps) {
  const encodedId = encodeURIComponent(videoId);
  const maxResUrl = `https://i.ytimg.com/vi/${encodedId}/maxresdefault.jpg`;
  const mediumResUrl = `https://i.ytimg.com/vi/${encodedId}/mqdefault.jpg`;

  const [fallbackForVideoId, setFallbackForVideoId] = useState<string | null>(
    null
  );
  const src = fallbackForVideoId === videoId ? mediumResUrl : maxResUrl;

  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      priority={priority}
      className={className}
      onError={() => {
        if (src !== mediumResUrl) {
          setFallbackForVideoId(videoId);
        }
      }}
      onLoad={(event) => {
        const img = event.currentTarget;
        if (src === maxResUrl && img.naturalWidth > 0 && img.naturalWidth <= 120) {
          setFallbackForVideoId(videoId);
        }
      }}
    />
  );
}
