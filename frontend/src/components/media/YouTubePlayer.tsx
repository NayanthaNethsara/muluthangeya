"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

interface YouTubePlayerProps {
  videoId: string;
  title: string;
  startSeconds?: number;
  playTrigger?: number;
  onPlayStart?: () => void;
}

const YOUTUBE_ORIGIN = "https://www.youtube.com";

export function YouTubePlayer({
  videoId,
  title,
  startSeconds = 0,
  playTrigger = 0,
  onPlayStart,
}: YouTubePlayerProps) {
  const playerId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isReadyRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const onPlayStartRef = useRef(onPlayStart);

  const [origin] = useState(() =>
    typeof window !== "undefined" ? window.location.origin : ""
  );
  const [fallbackStart, setFallbackStart] = useState<{
    start: number;
    autoplay: number;
  } | null>(null);

  useEffect(() => {
    onPlayStartRef.current = onPlayStart;
  }, [onPlayStart]);

  useEffect(() => {
    isReadyRef.current = false;
    pendingSeekRef.current = null;
    setFallbackStart(null);
  }, [videoId]);

  const postPlayerCommand = useCallback((func: string, args: unknown[] = []) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      YOUTUBE_ORIGIN
    );
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_ORIGIN || typeof event.data !== "string") {
        return;
      }
      try {
        const payload = JSON.parse(event.data) as {
          event?: string;
          info?: unknown;
        };
        if (payload.event === "onReady") {
          isReadyRef.current = true;
          if (pendingSeekRef.current !== null) {
            const targetSeconds = pendingSeekRef.current;
            pendingSeekRef.current = null;
            postPlayerCommand("seekTo", [targetSeconds, true]);
            postPlayerCommand("playVideo");
          }
        } else if (payload.event === "onStateChange" && payload.info === 1) {
          onPlayStartRef.current?.();
        }
      } catch {
        // Ignore non-JSON postMessage frames.
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [postPlayerCommand]);

  const safeStart = Math.max(0, Math.floor(startSeconds));

  useEffect(() => {
    if (playTrigger <= 0) {
      return;
    }

    onPlayStartRef.current?.();
    containerRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });

    if (isReadyRef.current) {
      postPlayerCommand("seekTo", [safeStart, true]);
      postPlayerCommand("playVideo");
    } else {
      pendingSeekRef.current = safeStart;
      setFallbackStart({ start: safeStart, autoplay: 1 });
    }
  }, [playTrigger, postPlayerCommand, safeStart]);

  function handleIframeLoad() {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "listening", id: playerId }),
      YOUTUBE_ORIGIN
    );
  }

  const queryParams = new URLSearchParams({
    enablejsapi: "1",
    playsinline: "1",
    rel: "0",
  });
  if (origin) {
    queryParams.set("origin", origin);
  }
  if (fallbackStart) {
    queryParams.set("start", String(fallbackStart.start));
    queryParams.set("autoplay", String(fallbackStart.autoplay));
  }

  const embedUrl = `${YOUTUBE_ORIGIN}/embed/${encodeURIComponent(
    videoId
  )}?${queryParams.toString()}`;

  return (
    <div
      ref={containerRef}
      className="aspect-video w-full scroll-mt-16 overflow-hidden rounded-2xl bg-surface-strong"
    >
      <iframe
        key={videoId}
        ref={iframeRef}
        src={embedUrl}
        title={title}
        onLoad={handleIframeLoad}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        suppressHydrationWarning
        className="h-full w-full border-0"
      />
    </div>
  );
}
