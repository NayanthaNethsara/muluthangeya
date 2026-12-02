"use client";

import { LocalizedStep, formatTimestamp } from "@/lib/api";
import { PauseIcon, PlayIcon, VideoIcon } from "./Icons";

interface StepCardProps {
  step: LocalizedStep;
  isSelected: boolean;
  isPlaying: boolean;
  onSelectStep: (stepNumber: number) => void;
  onToggleStepPlay: (stepNumber: number) => void;
  onSeekVideo: (stepNumber: number, timestampSeconds: number) => void;
}

export function StepCard({
  step,
  isSelected,
  isPlaying,
  onSelectStep,
  onToggleStepPlay,
  onSeekVideo,
}: StepCardProps) {
  return (
    <li
      className={`rounded-lg border p-3.5 ${
        isSelected
          ? "border-border-strong bg-accent-warm/35"
          : "border-border bg-surface-card hover:bg-surface-elevated"
      }`}
    >
      <article className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => onToggleStepPlay(step.step_number)}
          aria-label={
            isPlaying
              ? `පියවර ${step.step_number} නවත්වන්න`
              : `පියවර ${step.step_number} අසන්න`
          }
          className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            isSelected
              ? "bg-primary text-primary-foreground"
              : "border border-border bg-surface text-foreground hover:bg-primary hover:text-primary-foreground"
          }`}
        >
          {isPlaying ? (
            <PauseIcon className="h-4 w-4" />
          ) : (
            <PlayIcon className="h-4 w-4" />
          )}
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectStep(step.step_number)}
              className="text-left text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              පියවර {step.step_number}
              {isPlaying ? " · වාදනය වේ" : ""}
            </button>

            <button
              type="button"
              onClick={() =>
                onSeekVideo(step.step_number, step.timestamp_seconds)
              }
              aria-label={`වීඩියෝවේ පියවර ${step.step_number} බලන්න`}
              className="inline-flex items-center gap-1 rounded-md bg-reference-subtle px-2 py-0.5 text-xs font-medium text-reference hover:opacity-90"
            >
              <VideoIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="tabular-nums">
                {formatTimestamp(step.timestamp_seconds)}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSelectStep(step.step_number)}
            className="text-left text-sm leading-relaxed text-foreground sm:text-base"
          >
            {step.written_si}
          </button>
        </div>
      </article>
    </li>
  );
}
