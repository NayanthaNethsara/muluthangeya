"use client";

import { CSSProperties, ChangeEvent, useEffect, useRef, useState } from "react";
import { formatTimestamp } from "@/lib/api";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  ReplayIcon,
  VolumeIcon,
  VolumeOffIcon,
} from "./Icons";

interface AudioPlayerProps {
  src: string;
  label: string;
  playingLabel?: string;
  replayLabel?: string;
  playerId?: string;
  activePlayerId?: string | null;
  onActivate?: (playerId: string) => void;
  onPlaybackChange?: (isPlaying: boolean) => void;
  autoPlayOnChange?: boolean;
  playTrigger?: number;
  variant?: "bar" | "compact";
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
}

export function AudioPlayer({
  src,
  label,
  playingLabel = "නවත්වන්න",
  replayLabel = "නැවත අසන්න",
  playerId,
  activePlayerId,
  onActivate,
  onPlaybackChange,
  autoPlayOnChange = false,
  playTrigger = 0,
  variant = "compact",
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    onPlaybackChange?.(isPlaying);
  }, [isPlaying, onPlaybackChange]);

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
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    audioElement.load();

    if (autoPlayOnChange || playTrigger > 0) {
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
  }, [autoPlayOnChange, onActivate, playTrigger, playerId, src]);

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

  function handleToggleMute() {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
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

  function handleSeek(event: ChangeEvent<HTMLInputElement>) {
    const audioElement = audioRef.current;
    const nextTime = Number(event.target.value);
    setCurrentTime(nextTime);
    if (audioElement) {
      audioElement.currentTime = nextTime;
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

  const audioElementMarkup = (
    <audio
      ref={audioRef}
      src={src}
      muted={isMuted}
      preload="metadata"
      onLoadedMetadata={handleLoadedMetadata}
      onTimeUpdate={handleTimeUpdate}
      onEnded={handleEnded}
      onPause={() => setIsPlaying(false)}
    />
  );

  if (variant === "bar") {
    const scrubStyle = {
      "--scrub-progress": `${progressPercent}%`,
    } as CSSProperties;

    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-foreground sm:gap-3">
        {audioElementMarkup}

        <div className="flex items-center gap-1">
          {onPrev && (
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              aria-label="පෙර පියවර"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-card text-foreground hover:bg-surface-elevated disabled:opacity-35"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={handleTogglePlayback}
            aria-label={buttonText}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:opacity-90"
          >
            {isPlaying ? (
              <PauseIcon className="h-4 w-4" />
            ) : hasEnded ? (
              <ReplayIcon className="h-4 w-4" />
            ) : (
              <PlayIcon className="h-4 w-4" />
            )}
          </button>

          {onNext && (
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              aria-label="ඊළඟ පියවර"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-card text-foreground hover:bg-surface-elevated disabled:opacity-35"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          )}
        </div>

        <span className="shrink-0 text-xs font-normal tabular-nums text-foreground">
          {formatTimestamp(currentTime)}
        </span>

        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.25}
          value={duration > 0 ? currentTime : 0}
          onChange={handleSeek}
          disabled={duration <= 0}
          aria-label={label}
          style={scrubStyle}
          className="audio-scrubber min-w-0 flex-1"
        />

        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
          {duration > 0 ? formatTimestamp(duration) : "--:--"}
        </span>

        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted ? "ශබ්දය සක්‍රීය කරන්න" : "ශබ්දය නිහඬ කරන්න"}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-foreground hover:bg-surface-elevated"
        >
          {isMuted ? (
            <VolumeOffIcon className="h-4 w-4" />
          ) : (
            <VolumeIcon className="h-4 w-4" />
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {audioElementMarkup}
      <button
        type="button"
        onClick={handleTogglePlayback}
        className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ${
          isPlaying
            ? "border border-border-strong bg-surface-card text-foreground"
            : "bg-primary text-primary-foreground hover:opacity-90"
        }`}
      >
        {isPlaying ? (
          <PauseIcon className="h-4 w-4 shrink-0" />
        ) : hasEnded ? (
          <ReplayIcon className="h-4 w-4 shrink-0" />
        ) : (
          <PlayIcon className="h-4 w-4 shrink-0" />
        )}
        <span>{buttonText}</span>
      </button>
      <div
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full bg-primary transition-[width] duration-150"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}
