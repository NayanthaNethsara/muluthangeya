"use client";

import { useEffect } from "react";

interface YouTubePlayerProps {
  videoId: string;
  title: string;
  startSeconds?: number;
  playTrigger?: number;
  onPlayStart?: () => void;
}

export function YouTubePlayer({
  videoId,
  title,
  startSeconds = 0,
  playTrigger = 0,
  onPlayStart,
}: YouTubePlayerProps) {
  useEffect(() => {
    if (playTrigger > 0) {
      onPlayStart?.();
    }
  }, [onPlayStart, playTrigger]);

  const safeStart = Math.max(0, Math.floor(startSeconds));
  const autoPlay = playTrigger > 0 ? 1 : 0;
  const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    videoId
  )}?start=${safeStart}&autoplay=${autoPlay}&rel=0&modestbranding=1`;

  return (
    <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-surface-elevated">
      <iframe
        key={`${videoId}-${safeStart}-${playTrigger}`}
        src={embedUrl}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        className="h-full w-full border-0"
      />
    </div>
  );
}
