"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";

interface YouTubePlayerProps {
  videoId: string;
  title: string;
  initialStartSeconds?: number;
  startSeconds?: number;
  playTrigger?: number;
  onPlayStart?: () => void;
  onTimeUpdate?: (currentTimeSeconds: number) => void;
}

const YOUTUBE_ORIGIN = "https://www.youtube.com";
const subscribeNoop = () => () => {};

export function YouTubePlayer({
  videoId,
  title,
  initialStartSeconds = 0,
  startSeconds = 0,
  playTrigger = 0,
  onPlayStart,
  onTimeUpdate,
}: YouTubePlayerProps) {
  const playerId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isReadyRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const loadedVideoIdRef = useRef(videoId);
  const onPlayStartRef = useRef(onPlayStart);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const isPlayingRef = useRef(false);
  const lastReportedSecondRef = useRef(-1);

  const origin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => ""
  );

  useEffect(() => {
    onPlayStartRef.current = onPlayStart;
  }, [onPlayStart]);

  useEffect(() => {
    onTimeUpdateRef.current = onTimeUpdate;
  }, [onTimeUpdate]);

  useEffect(() => {
    if (loadedVideoIdRef.current !== videoId) {
      loadedVideoIdRef.current = videoId;
      isReadyRef.current = false;
      pendingSeekRef.current = null;
      isPlayingRef.current = false;
      lastReportedSecondRef.current = -1;
    }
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
      if (
        iframeRef.current?.contentWindow &&
        event.source !== iframeRef.current.contentWindow
      ) {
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
        } else if (payload.event === "onStateChange") {
          isPlayingRef.current = payload.info === 1;
          if (payload.info === 1) {
            onPlayStartRef.current?.();
          }
        } else if (
          payload.event === "infoDelivery" &&
          payload.info &&
          typeof payload.info === "object"
        ) {
          const info = payload.info as {
            currentTime?: unknown;
            playerState?: unknown;
          };
          if (typeof info.playerState === "number") {
            isPlayingRef.current = info.playerState === 1;
            if (info.playerState === 1) {
              onPlayStartRef.current?.();
            }
          }
          if (isPlayingRef.current && typeof info.currentTime === "number") {
            const wholeSecond = Math.floor(info.currentTime);
            if (
              wholeSecond >= 0 &&
              wholeSecond !== lastReportedSecondRef.current
            ) {
              lastReportedSecondRef.current = wholeSecond;
              onTimeUpdateRef.current?.(wholeSecond);
            }
          }
        }
      } catch {
        // Ignore non-JSON postMessage frames.
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [postPlayerCommand]);

  const safeInitialStart = Math.max(0, Math.floor(initialStartSeconds));
  const safeStart = Math.max(0, Math.floor(startSeconds));

  const buildEmbedUrl = useCallback(
    (startAt?: number, autoplay?: boolean) => {
      const queryParams = new URLSearchParams({
        enablejsapi: "1",
        playsinline: "1",
        rel: "0",
      });
      if (origin) {
        queryParams.set("origin", origin);
      }
      if (startAt !== undefined) {
        queryParams.set("start", String(startAt));
      }
      if (autoplay) {
        queryParams.set("autoplay", "1");
      }
      return `${YOUTUBE_ORIGIN}/embed/${encodeURIComponent(
        videoId
      )}?${queryParams.toString()}`;
    },
    [origin, videoId]
  );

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
      if (iframeRef.current) {
        iframeRef.current.src = buildEmbedUrl(safeStart, true);
      }
    }
  }, [buildEmbedUrl, playTrigger, postPlayerCommand, safeStart]);

  function handleIframeLoad() {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "listening", id: playerId }),
      YOUTUBE_ORIGIN
    );
  }

  return (
    <div
      ref={containerRef}
      className="aspect-video w-full scroll-mt-16 overflow-hidden rounded-2xl bg-surface-strong"
    >
      <iframe
        key={videoId}
        ref={iframeRef}
        src={buildEmbedUrl(safeInitialStart > 0 ? safeInitialStart : undefined)}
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
