"use client";

import {
  LocalizedStep,
  buildYouTubeTimestampUrl,
  formatTimestamp,
} from "@/lib/api";
import { AudioPlayer } from "./AudioPlayer";
import { VideoIcon } from "./Icons";

interface StepCardProps {
  step: LocalizedStep;
  youtubeVideoId: string;
  isActive: boolean;
  activePlayerId: string | null;
  onActivateStep: (stepNumber: number, playerId: string) => void;
}

export function StepCard({
  step,
  youtubeVideoId,
  isActive,
  activePlayerId,
  onActivateStep,
}: StepCardProps) {
  const playerId = `step-${step.step_number}`;
  const videoMomentUrl = buildYouTubeTimestampUrl(
    youtubeVideoId,
    step.timestamp_seconds
  );

  return (
    <li
      className={`rounded-2xl border p-4 transition-colors sm:p-5 ${
        isActive
          ? "border-primary bg-surface-elevated"
          : "border-border bg-surface"
      }`}
    >
      <article className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3">
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${
              isActive
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-foreground"
            }`}
          >
            පියවර {step.step_number}
          </span>
          <a
            href={videoMomentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-reference bg-reference-subtle px-3 py-1.5 text-sm font-medium text-reference hover:opacity-90"
          >
            <VideoIcon className="h-4 w-4 shrink-0" />
            <span>වීඩියෝව ({formatTimestamp(step.timestamp_seconds)})</span>
          </a>
        </div>

        <p className="text-lg leading-relaxed text-foreground">
          {step.written_si}
        </p>

        <AudioPlayer
          src={step.audio_url}
          label={`පියවර ${step.step_number} අසන්න`}
          playerId={playerId}
          activePlayerId={activePlayerId}
          onActivate={(activatedId) => onActivateStep(step.step_number, activatedId)}
        />
      </article>
    </li>
  );
}
