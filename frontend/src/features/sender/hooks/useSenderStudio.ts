"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { UnauthorizedError } from "@/lib/http-client";
import { buildRecipePagePath } from "@/lib/share";
import {
  extractYouTubeVideoId,
  fetchYouTubeVideoMetadata,
} from "@/lib/youtube";
import { createRecipeJob, fetchJobStatus } from "@/services/jobs.service";
import { deleteRecipe, fetchRecentRecipes } from "@/services/recipes.service";
import {
  JobResponse,
  JobStatus,
  RecipeResponse,
  StudioAgentStatus,
  YouTubeVideoMetadata,
} from "@/types";

interface UseSenderStudioOptions {
  authenticatedUser: string | null;
  onUnauthorized: () => void;
}

const GENERATION_STAGE_MESSAGES: Record<JobStatus, string> = {
  PENDING: "Extracting recipe audio & culinary timestamps...",
  EXTRACTING_VIDEO: "Extracting recipe audio & culinary timestamps...",
  LOCALIZING_RECIPE: "Translating steps into natural kitchen Sinhala (සිංහල)...",
  GENERATING_AUDIO:
    "Synthesizing Sinhala voice playback & publishing public link...",
  COMPLETED: "Sinhala guide ready. Opening public page...",
  FAILED: "Could not process this YouTube video. Please verify the link.",
};

function persistSessionHomeownerNote(recipeId: string, note: string) {
  const trimmed = note.trim();
  if (!trimmed || typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(`muluthangeya_note_${recipeId}`, trimmed);
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export function useSenderStudio({
  authenticatedUser,
  onUnauthorized,
}: UseSenderStudioOptions) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const homeownerNoteRef = useRef("");

  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [homeownerNote, setHomeownerNote] = useState("");
  const [verifiedVideo, setVerifiedVideo] =
    useState<YouTubeVideoMetadata | null>(null);
  const [verificationStatus, setVerificationStatus] =
    useState<StudioAgentStatus>("idle");
  const [previewEmbedInCard, setPreviewEmbedInCard] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingRecipeId, setDeletingRecipeId] = useState<string | null>(null);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [recentRecipes, setRecentRecipes] = useState<RecipeResponse[]>([]);

  useEffect(() => {
    homeownerNoteRef.current = homeownerNote;
  }, [homeownerNote]);

  const loadRecentRecipes = useCallback(async () => {
    try {
      const items = await fetchRecentRecipes(12);
      setRecentRecipes(items);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
      }
    }
  }, [onUnauthorized]);

  useEffect(() => {
    if (!authenticatedUser) {
      return;
    }
    let isCancelled = false;

    fetchRecentRecipes(12)
      .then((items) => {
        if (!isCancelled) {
          setRecentRecipes(items);
        }
      })
      .catch((error) => {
        if (!isCancelled && error instanceof UnauthorizedError) {
          onUnauthorized();
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [authenticatedUser, onUnauthorized]);

  useEffect(() => {
    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      return;
    }

    const videoId = extractYouTubeVideoId(trimmed);
    if (!videoId) {
      const timerId = window.setTimeout(() => {
        setVerificationStatus("invalid_url");
        setVerifiedVideo(null);
      }, 280);
      return () => window.clearTimeout(timerId);
    }

    let isCancelled = false;
    fetchYouTubeVideoMetadata(videoId, trimmed).then((metadata) => {
      if (isCancelled) {
        return;
      }
      setVerifiedVideo(metadata);
      setVerificationStatus("verified");
    });

    return () => {
      isCancelled = true;
    };
  }, [youtubeUrl]);

  const navigateToCompletedRecipe = useCallback(
    async (recipeId: string, shareToken?: string | null) => {
      persistSessionHomeownerNote(recipeId, homeownerNoteRef.current);
      await loadRecentRecipes();
      router.push(buildRecipePagePath(recipeId, shareToken));
    },
    [loadRecentRecipes, router]
  );

  useEffect(() => {
    if (
      !authenticatedUser ||
      !job ||
      job.status === "COMPLETED" ||
      job.status === "FAILED"
    ) {
      return;
    }

    const timerId = window.setInterval(async () => {
      try {
        const updatedJob = await fetchJobStatus(job.id);
        setJob(updatedJob);
        if (updatedJob.status === "COMPLETED" && updatedJob.recipe_id) {
          await navigateToCompletedRecipe(
            updatedJob.recipe_id,
            updatedJob.share_token
          );
        }
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          onUnauthorized();
          return;
        }
        setValidationError(
          error instanceof Error
            ? error.message
            : "Failed to check job status."
        );
      }
    }, 2000);

    return () => window.clearInterval(timerId);
  }, [authenticatedUser, job, navigateToCompletedRecipe, onUnauthorized]);

  const isProcessing =
    job !== null && job.status !== "COMPLETED" && job.status !== "FAILED";

  const agentStatus: StudioAgentStatus =
    isSubmitting || isProcessing
      ? "generating"
      : job?.status === "FAILED"
        ? "failed"
        : verificationStatus;

  const agentCustomMessage =
    isSubmitting || isProcessing
      ? GENERATION_STAGE_MESSAGES[job?.status ?? "PENDING"]
      : job?.status === "FAILED"
        ? job.error_message || GENERATION_STAGE_MESSAGES.FAILED
        : undefined;

  function applyUrlInput(nextUrl: string) {
    setYoutubeUrl(nextUrl);
    setPreviewEmbedInCard(false);
    setValidationError(null);
    if (job?.status === "FAILED") {
      setJob(null);
    }

    const trimmed = nextUrl.trim();
    if (!trimmed) {
      setVerificationStatus("idle");
      setVerifiedVideo(null);
      return;
    }

    if (extractYouTubeVideoId(trimmed)) {
      setVerificationStatus("verifying");
    } else {
      setVerifiedVideo(null);
    }
  }

  function handleUrlChange(value: string) {
    applyUrlInput(value);
  }

  function handleSelectSample(sampleUrl: string) {
    if (isSubmitting || isProcessing) {
      return;
    }
    applyUrlInput(sampleUrl);
  }

  async function handlePasteFromClipboard() {
    if (isSubmitting || isProcessing) {
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        applyUrlInput(text.trim());
      }
    } catch {
      inputRef.current?.focus();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || isProcessing) {
      return;
    }

    const trimmedUrl = youtubeUrl.trim();
    if (!trimmedUrl || !extractYouTubeVideoId(trimmedUrl)) {
      setVerificationStatus("invalid_url");
      setValidationError(
        "Please paste a valid youtube.com or youtu.be cooking video link."
      );
      inputRef.current?.focus();
      return;
    }

    setValidationError(null);
    setIsSubmitting(true);
    try {
      const createdJob = await createRecipeJob(
        trimmedUrl,
        false,
        homeownerNote
      );
      setJob(createdJob);
      if (createdJob.status === "COMPLETED" && createdJob.recipe_id) {
        await navigateToCompletedRecipe(
          createdJob.recipe_id,
          createdJob.share_token
        );
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setValidationError(
        error instanceof Error
          ? error.message
          : "Could not start recipe conversion. Please try again."
      );
      inputRef.current?.focus();
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleReset() {
    setYoutubeUrl("");
    setHomeownerNote("");
    setVerifiedVideo(null);
    setVerificationStatus("idle");
    setPreviewEmbedInCard(false);
    setValidationError(null);
    setJob(null);
    inputRef.current?.focus();
  }

  async function handleDeleteRecipe(recipeId: string) {
    setValidationError(null);
    setDeletingRecipeId(recipeId);
    try {
      await deleteRecipe(recipeId);
      setRecentRecipes((previous) =>
        previous.filter((item) => item.id !== recipeId)
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setValidationError(
        error instanceof Error
          ? error.message
          : "Could not delete this guide. Please try again."
      );
    } finally {
      setDeletingRecipeId(null);
    }
  }

  const clearSessionState = useCallback(() => {
    setJob(null);
    setRecentRecipes([]);
    setVerifiedVideo(null);
    setVerificationStatus("idle");
    setYoutubeUrl("");
    setHomeownerNote("");
  }, []);

  return {
    inputRef,
    youtubeUrl,
    homeownerNote,
    verifiedVideo,
    agentStatus,
    agentCustomMessage,
    previewEmbedInCard,
    validationError,
    isSubmitting,
    isProcessing,
    deletingRecipeId,
    job,
    recentRecipes,
    setHomeownerNote,
    setPreviewEmbedInCard,
    handleUrlChange,
    handleSelectSample,
    handlePasteFromClipboard,
    handleSubmit,
    handleReset,
    handleDeleteRecipe,
    clearSessionState,
  };
}
