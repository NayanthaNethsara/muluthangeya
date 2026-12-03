"use client";

import { Loader2 } from "lucide-react";
import { StudioAgentStatus } from "@/types";

interface AgentStatusOrbProps {
  status: StudioAgentStatus;
  customMessage?: string;
}

const STATUS_DISPLAY: Record<
  StudioAgentStatus,
  {
    badge: string;
    message: string;
    dotClass: string;
  }
> = {
  idle: {
    badge: "Muluthangeya AI",
    message: "Ready to translate your YouTube recipe into Sinhala.",
    dotClass: "bg-success",
  },
  verifying: {
    badge: "Verifying",
    message: "Checking video stream and channel details...",
    dotClass: "bg-warning",
  },
  verified: {
    badge: "Verified",
    message: "Video confirmed and ready for Sinhala transcription.",
    dotClass: "bg-success",
  },
  invalid_url: {
    badge: "Check URL",
    message: "Please paste a valid YouTube link (youtube.com or youtu.be).",
    dotClass: "bg-destructive",
  },
  generating: {
    badge: "Transcribing",
    message: "Preparing Sinhala voiceover and public chef guide...",
    dotClass: "bg-primary",
  },
  failed: {
    badge: "Failed",
    message: "Could not process this YouTube video.",
    dotClass: "bg-destructive",
  },
};

export function AgentStatusOrb({ status, customMessage }: AgentStatusOrbProps) {
  const current = STATUS_DISPLAY[status];
  const isBusy = status === "verifying" || status === "generating";

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-card px-3 py-1.5 text-muted-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)]"
    >
      {isBusy ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-foreground" />
      ) : (
        <span className="relative flex h-2 w-2 shrink-0">
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-50 motion-safe:animate-ping ${current.dotClass}`}
          />
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${current.dotClass}`}
          />
        </span>
      )}
      <p className="text-xs leading-snug text-muted-foreground">
        <span className="mr-1.5 font-semibold text-foreground">
          {current.badge}
        </span>
        <span className="hidden sm:inline">
          {customMessage || current.message}
        </span>
      </p>
    </div>
  );
}
