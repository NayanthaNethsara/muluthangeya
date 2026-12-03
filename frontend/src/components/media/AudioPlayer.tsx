"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

interface AudioPlayerProps {
  src: string;
  label: string;
  playingLabel?: string;
  replayLabel?: string;
  playerId?: string;
  activePlayerId?: string | null;
  onActivate?: (playerId: string) => void;
  autoPlayOnChange?: boolean;
}

export function AudioPlayer({
  src,
  label,
  playingLabel = "නවත්වන්න",
  replayLabel = "නැවත අසන්න",
  playerId,
  activePlayerId,
  onActivate,
  autoPlayOnChange = false,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement) {
      return;
    }
    if (playerId && activePlayerId && activePlayerId !== playerId && !audioElement.paused) {
      audioElement.pause();
    }
  }, [activePlayerId, playerId]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement || !src) {
      return;
    }
    audioElement.load();

    if (autoPlayOnChange) {
      if (playerId && onActivate) {
        onActivate(playerId);
      }
      audioElement
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
        });
    }
  }, [autoPlayOnChange, onActivate, playerId, src]);

  function handleTogglePlayback() {
    const audioElement = audioRef.current;
    if (!audioElement || !src) {
      return;
    }

    if (isPlaying) {
      audioElement.pause();
      return;
    }

    if (hasEnded) {
      audioElement.currentTime = 0;
      setHasEnded(false);
    }
    if (playerId && onActivate) {
      onActivate(playerId);
    }
    audioElement
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch(() => {
        setIsPlaying(false);
      });
  }

  function handleLoadStart() {
    setHasEnded(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
  }

  function handleLoadedMetadata() {
    const audioElement = audioRef.current;
    if (!audioElement || Number.isNaN(audioElement.duration)) {
      return;
    }
    setDuration(audioElement.duration);
  }

  function handleTimeUpdate() {
    const audioElement = audioRef.current;
    if (!audioElement) {
      return;
    }
    setCurrentTime(audioElement.currentTime);
    if (audioElement.duration && !Number.isNaN(audioElement.duration)) {
      setDuration(audioElement.duration);
    }
  }

  function handleEnded() {
    setIsPlaying(false);
    setHasEnded(true);
    if (duration > 0) {
      setCurrentTime(duration);
    }
  }

  const progressPercent =
    duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;
  const buttonText = isPlaying ? playingLabel : hasEnded ? replayLabel : label;

  return (
    <div className="flex flex-col gap-1.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadStart={handleLoadStart}
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />
      <button
        type="button"
        onClick={handleTogglePlayback}
        className={`inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
          isPlaying
            ? "bg-surface-strong text-foreground hover:bg-surface-hover"
            : "bg-primary text-primary-foreground hover:bg-primary-hover"
        }`}
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 shrink-0 fill-current" />
        ) : hasEnded ? (
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
        )}
        <span className="font-sinhala">{buttonText}</span>
      </button>
      <div
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-surface-strong"
      >
        <div
          className="h-full bg-primary transition-[width] duration-150"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}
