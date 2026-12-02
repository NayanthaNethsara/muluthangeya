"use client";

import { useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon, ReplayIcon } from "./Icons";

interface AudioPlayerProps {
  src: string;
  label: string;
  playingLabel?: string;
  replayLabel?: string;
  playerId?: string;
  activePlayerId?: string | null;
  onActivate?: (playerId: string) => void;
  autoPlayOnChange?: boolean;
  compact?: boolean;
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
  compact = false,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement) {
      return;
    }
    if (playerId && activePlayerId && activePlayerId !== playerId && isPlaying) {
      audioElement.pause();
      setIsPlaying(false);
    }
  }, [activePlayerId, isPlaying, playerId]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement || !src) {
      return;
    }
    setHasEnded(false);
    setProgressPercent(0);
    setIsPlaying(false);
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
    if (!audioElement) {
      return;
    }

    if (isPlaying) {
      audioElement.pause();
      setIsPlaying(false);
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

  function handleTimeUpdate() {
    const audioElement = audioRef.current;
    if (!audioElement || !audioElement.duration || Number.isNaN(audioElement.duration)) {
      return;
    }
    setProgressPercent(
      Math.min(100, Math.round((audioElement.currentTime / audioElement.duration) * 100))
    );
  }

  function handleEnded() {
    setIsPlaying(false);
    setHasEnded(true);
    setProgressPercent(100);
  }

  const buttonText = isPlaying ? playingLabel : hasEnded ? replayLabel : label;

  return (
    <div className="flex flex-col gap-2">
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onPause={() => setIsPlaying(false)}
      />
      <button
        type="button"
        onClick={handleTogglePlayback}
        aria-pressed={isPlaying}
        className={`inline-flex w-full items-center justify-center gap-2.5 rounded-xl font-semibold transition-colors ${
          compact ? "min-h-11 px-4 py-2 text-sm" : "min-h-12 px-5 py-3 text-base"
        } ${
          isPlaying
            ? "bg-primary-subtle text-primary border border-primary"
            : "bg-primary text-primary-foreground hover:opacity-95"
        }`}
      >
        {isPlaying ? (
          <PauseIcon className="h-5 w-5 shrink-0" />
        ) : hasEnded ? (
          <ReplayIcon className="h-5 w-5 shrink-0" />
        ) : (
          <PlayIcon className="h-5 w-5 shrink-0" />
        )}
        <span>{buttonText}</span>
      </button>
      <div
        aria-hidden="true"
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full bg-primary transition-[width] duration-150"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}
