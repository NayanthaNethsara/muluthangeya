"use client";

import { CSSProperties, ChangeEvent, useEffect, useRef, useState } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTimestamp } from "@/lib/youtube";

interface SinhalaAudioPlayerProps {
  src: string;
  trackTitle: string;
  trackSubtitle: string;
  playerId: string;
  activePlayerId: string | null;
  onActivate: (playerId: string) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
  playTrigger: number;
  onPrev: () => void;
  onNext: () => void;
  onRestart: () => void;
  onEnded?: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

const PLAYBACK_SPEEDS = [0.85, 1, 1.15] as const;

export function SinhalaAudioPlayer({
  src,
  trackTitle,
  trackSubtitle,
  playerId,
  activePlayerId,
  onActivate,
  onPlaybackChange,
  playTrigger,
  onPrev,
  onNext,
  onRestart,
  onEnded,
  hasPrev,
  hasNext,
}: SinhalaAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(1);
  const [hasEnded, setHasEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const playbackRate = PLAYBACK_SPEEDS[speedIndex];

  useEffect(() => {
    onPlaybackChange(isPlaying);
  }, [isPlaying, onPlaybackChange]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement) {
      return;
    }
    if (activePlayerId && activePlayerId !== playerId && !audioElement.paused) {
      audioElement.pause();
    }
  }, [activePlayerId, playerId]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement) {
      return;
    }
    audioElement.playbackRate = playbackRate;
  }, [playbackRate, src]);

  useEffect(() => {
    const audioElement = audioRef.current;
    if (!audioElement || !src) {
      return;
    }
    audioElement.load();
    audioElement.playbackRate = playbackRate;

    if (playTrigger > 0) {
      onActivate(playerId);
      audioElement
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
        });
    }
  }, [onActivate, playbackRate, playTrigger, playerId, src]);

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
    onActivate(playerId);
    audioElement.playbackRate = playbackRate;
    audioElement
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch(() => {
        setIsPlaying(false);
      });
  }

  function handlePrevClick() {
    const audioElement = audioRef.current;
    if (audioElement && audioElement.currentTime > 2) {
      audioElement.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    onPrev();
  }

  function handleRestartClick() {
    const audioElement = audioRef.current;
    if (audioElement) {
      audioElement.currentTime = 0;
      setCurrentTime(0);
    }
    onRestart();
  }

  function handleToggleMute() {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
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

  function handleSeek(event: ChangeEvent<HTMLInputElement>) {
    const audioElement = audioRef.current;
    const nextTime = Number(event.target.value);
    setCurrentTime(nextTime);
    if (audioElement) {
      audioElement.currentTime = nextTime;
    }
  }

  function handleTrackEnded() {
    setIsPlaying(false);
    setHasEnded(true);
    if (duration > 0) {
      setCurrentTime(duration);
    }
    onEnded?.();
  }

  const progressPercent =
    duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  const scrubStyle = {
    "--scrub-progress": `${progressPercent}%`,
  } as CSSProperties;

  return (
    <div className="card-elevated rounded-2xl px-3.5 py-3 text-foreground">
      <audio
        ref={audioRef}
        src={src}
        muted={isMuted}
        preload="metadata"
        onLoadStart={handleLoadStart}
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleTrackEnded}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={handleTogglePlayback}
            disabled={!src}
            aria-label={
              isPlaying ? "Pause Sinhala audio" : "Play Sinhala audio"
            }
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary text-primary-foreground transition-all hover:bg-primary-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-sinhala truncate text-[13.5px] font-semibold text-foreground">
                {trackTitle}
              </span>
              <span className="hidden text-[11px] text-muted-foreground sm:inline">
                (si-LK)
              </span>
            </div>
            <p className="font-sinhala truncate text-[11px] text-muted-foreground">
              {trackSubtitle}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleRestartClick}
            aria-label="Restart from ingredients"
            title="Restart from beginning"
            className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-strong hover:text-foreground sm:inline-flex"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handlePrevClick}
            disabled={!hasPrev && currentTime <= 2}
            aria-label="Previous track"
            title="Previous"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-surface-elevated text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-30"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            aria-label="Next track"
            title="Next"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-surface-elevated text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-30"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setSpeedIndex((prev) => (prev + 1) % PLAYBACK_SPEEDS.length)
            }
            aria-label={`Playback speed ${playbackRate}x`}
            title="Playback Speed"
            className="h-8 cursor-pointer rounded-lg bg-surface-elevated px-2 text-[11px] font-semibold tabular-nums text-foreground transition-colors hover:bg-surface-hover"
          >
            {playbackRate}×
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? "Unmute Audio" : "Mute Audio"}
            title={isMuted ? "Unmute Audio" : "Mute Audio"}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-surface-elevated text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            {isMuted ? (
              <VolumeX className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2.5 text-[11px] tabular-nums text-muted-foreground">
        <span className="w-9">{formatTimestamp(currentTime)}</span>
        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.25}
          value={duration > 0 ? currentTime : 0}
          onChange={handleSeek}
          disabled={duration <= 0}
          aria-label="Sinhala transcription audio timeline"
          style={scrubStyle}
          className="audio-scrubber min-w-0 flex-1"
        />
        <span className="w-9 text-right">
          {duration > 0 ? formatTimestamp(duration) : "--:--"}
        </span>
      </div>
    </div>
  );
}
