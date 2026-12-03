import { requestJson } from "@/lib/http-client";
import { JobResponse } from "@/types";

export async function createRecipeJob(
  youtubeUrl: string,
  forceRefresh = false,
  homeownerNote?: string
): Promise<JobResponse> {
  const payload: {
    youtube_url: string;
    force_refresh: boolean;
    homeowner_note?: string;
  } = {
    youtube_url: youtubeUrl,
    force_refresh: forceRefresh,
  };

  const trimmedNote = homeownerNote?.trim();
  if (trimmedNote) {
    payload.homeowner_note = trimmedNote;
  }

  return requestJson<JobResponse>(
    "/jobs",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    { protected: true }
  );
}

export async function fetchJobStatus(jobId: string): Promise<JobResponse> {
  return requestJson<JobResponse>(
    `/jobs/${encodeURIComponent(jobId)}`,
    { cache: "no-store" },
    { protected: true }
  );
}
