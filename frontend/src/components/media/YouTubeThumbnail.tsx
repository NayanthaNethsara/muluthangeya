"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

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

  const [src, setSrc] = useState(maxResUrl);

  useEffect(() => {
    setSrc(maxResUrl);
  }, [maxResUrl]);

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
          setSrc(mediumResUrl);
        }
      }}
      onLoad={(event) => {
        const img = event.currentTarget;
        if (src === maxResUrl && img.naturalWidth > 0 && img.naturalWidth <= 120) {
          setSrc(mediumResUrl);
        }
      }}
    />
  );
}
