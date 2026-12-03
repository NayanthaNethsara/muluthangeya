"use client";

import { ArrowRight, CheckCircle2, ExternalLink, Play } from "lucide-react";
import { YouTubeThumbnail } from "@/components/media/YouTubeThumbnail";
import { JobResponse, JobStatus, YouTubeVideoMetadata } from "@/types";

interface VideoVerificationCardProps {
  video: YouTubeVideoMetadata;
  homeownerNote: string;
  previewEmbedInCard: boolean;
  isSubmitting: boolean;
  isProcessing: boolean;
  job: JobResponse | null;
  onChangeHomeownerNote: (value: string) => void;
  onTogglePreviewEmbed: (show: boolean) => void;
}

const PIPELINE_STAGES: Array<{
  status: JobStatus;
  label: string;
}> = [
  { status: "EXTRACTING_VIDEO", label: "Extracting" },
  { status: "LOCALIZING_RECIPE", label: "Sinhala" },
  { status: "GENERATING_AUDIO", label: "Audio" },
];

function getStageIndex(status: JobStatus | undefined): number {
  if (!status || status === "PENDING" || status === "EXTRACTING_VIDEO") {
    return 0;
  }
  if (status === "LOCALIZING_RECIPE") {
    return 1;
  }
  if (status === "GENERATING_AUDIO") {
    return 2;
  }
  if (status === "COMPLETED") {
    return 3;
  }
  return 0;
}

export function VideoVerificationCard({
  video,
  homeownerNote,
  previewEmbedInCard,
  isSubmitting,
  isProcessing,
  job,
  onChangeHomeownerNote,
  onTogglePreviewEmbed,
}: VideoVerificationCardProps) {
  const isBusy = isSubmitting || isProcessing;
  const activeStageIndex = getStageIndex(job?.status);

  return (
    <div className="card-elevated animate-fade-slide-up space-y-3 rounded-2xl p-3.5 sm:p-4">
      <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
        <div className="sm:col-span-6">
          <div className="group relative aspect-video w-full overflow-hidden rounded-xl bg-surface-strong">
            {previewEmbedInCard ? (
              <iframe
                title={video.title}
                src={`https://www.youtube.com/embed/${encodeURIComponent(
                  video.videoId
                )}?rel=0&autoplay=1&playsinline=1`}
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            ) : (
              <>
                <YouTubeThumbnail
                  videoId={video.videoId}
                  alt={`Thumbnail for ${video.title}`}
                  className="object-cover object-center transition-transform duration-500 group-hover:scale-[1.02]"
                  priority
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-media-scrim via-transparent to-transparent" />
                <button
                  type="button"
                  onClick={() => onTogglePreviewEmbed(true)}
                  aria-label="Preview embedded YouTube video"
                  className="absolute inset-0 flex cursor-pointer items-center justify-center"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/90 text-primary-foreground transition-transform duration-200 group-hover:scale-105">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                </button>
                <div className="pointer-events-none absolute right-3 bottom-2.5 left-3 flex items-center justify-between text-[11px] text-media-foreground">
                  <span className="truncate font-medium">
                    {video.channelName}
                  </span>
                  {video.durationEstimate && (
                    <span className="font-mono opacity-90">
                      {video.durationEstimate}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="space-y-3 sm:col-span-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-success">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                <span>Video Verified</span>
              </span>
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(
                  video.videoId
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>YouTube</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <h2 className="mt-0.5 line-clamp-2 text-sm font-bold leading-snug text-foreground sm:text-base">
              {video.title}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Channel:{" "}
              <span className="font-medium text-foreground">
                {video.channelName}
              </span>
            </p>
          </div>

          <input
            id="homeowner-note"
            type="text"
            value={homeownerNote}
            disabled={isBusy}
            onChange={(event) => onChangeHomeownerNote(event.target.value)}
            placeholder="Optional note for chef (e.g. 4 guests, mild chili)"
            aria-label="Optional kitchen note for your chef"
            className="w-full rounded-xl border border-border-strong/70 bg-background/60 px-3 py-2.5 text-base text-foreground placeholder:text-subtle-foreground transition-colors focus:border-primary focus:bg-surface-card focus:outline-none disabled:opacity-60 sm:text-xs"
          />

          <button
            type="submit"
            disabled={isBusy}
            className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-all hover:bg-primary-hover active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
          >
            {isBusy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
                <span>Creating Sinhala Page...</span>
              </>
            ) : (
              <>
                <span>Generate Public Page</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {isBusy && (
        <ol
          aria-label="Conversion progress"
          className="grid grid-cols-3 gap-2 pt-1"
        >
          {PIPELINE_STAGES.map((stage, index) => {
            const isDone = index < activeStageIndex;
            const isCurrent = index === activeStageIndex;
            return (
              <li
                key={stage.status}
                aria-current={isCurrent ? "step" : undefined}
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                  isCurrent
                    ? "bg-primary text-primary-foreground"
                    : isDone
                      ? "bg-success-subtle text-success"
                      : "bg-surface-elevated text-muted-foreground"
                }`}
              >
                <span>{stage.label}</span>
                <span>{isDone ? "Done" : isCurrent ? "Active" : "Queued"}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
