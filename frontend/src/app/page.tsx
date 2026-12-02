"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertIcon,
  CheckIcon,
  PlayIcon,
  ReplayIcon,
  ShareIcon,
} from "@/components/Icons";
import { LoginForm } from "@/components/LoginForm";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { YouTubeThumbnail } from "@/components/YouTubeThumbnail";
import {
  JobResponse,
  JobStatus,
  RecipeResponse,
  UnauthorizedError,
  buildWhatsAppShareUrl,
  clearStoredAuthToken,
  createRecipeJob,
  deleteRecipe,
  extractYouTubeVideoId,
  fetchCurrentUser,
  fetchJobStatus,
  fetchRecentRecipes,
  fetchRecipe,
  getStoredAuthToken,
} from "@/lib/api";

const PROGRESS_STAGES: Array<{
  status: JobStatus;
  label: string;
  progressValue: number;
}> = [
  { status: "EXTRACTING_VIDEO", label: "Extracting video", progressValue: 30 },
  {
    status: "LOCALIZING_RECIPE",
    label: "Localizing to Sinhala",
    progressValue: 65,
  },
  { status: "GENERATING_AUDIO", label: "Generating audio", progressValue: 90 },
];

function getStageIndex(status: JobStatus): number {
  if (status === "PENDING" || status === "EXTRACTING_VIDEO") {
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

export default function SenderPage() {
  const urlInputId = useId();
  const errorTextId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [hasInteracted, setHasInteracted] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [readyRecipeId, setReadyRecipeId] = useState<string | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [recentRecipes, setRecentRecipes] = useState<RecipeResponse[]>([]);
  const [shareBaseUrl, setShareBaseUrl] = useState("");
  const [authenticatedUser, setAuthenticatedUser] = useState<string | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  const loadRecentRecipes = useCallback(async (preferredId?: string) => {
    try {
      const items = await fetchRecentRecipes(12);
      setRecentRecipes(items);
      if (preferredId) {
        setSelectedRecipeId(preferredId);
      } else {
        setSelectedRecipeId((current) => current ?? items[0]?.id ?? null);
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        setAuthenticatedUser(null);
        return;
      }
      setRecentRecipes((previous) => previous);
    }
  }, []);

  useEffect(() => {
    setShareBaseUrl(window.location.origin);
    if (!getStoredAuthToken()) {
      setIsCheckingAuth(false);
      return;
    }

    fetchCurrentUser()
      .then((user) => {
        setAuthenticatedUser(user.username);
      })
      .catch(() => {
        clearStoredAuthToken();
        setAuthenticatedUser(null);
      })
      .finally(() => {
        setIsCheckingAuth(false);
      });
  }, []);

  useEffect(() => {
    if (authenticatedUser) {
      void loadRecentRecipes();
    }
  }, [authenticatedUser, loadRecentRecipes]);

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
          const loadedRecipe = await fetchRecipe(updatedJob.recipe_id);
          setReadyRecipeId(loadedRecipe.id);
          await loadRecentRecipes(loadedRecipe.id);
        }
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          setAuthenticatedUser(null);
          return;
        }
        setValidationError(
          error instanceof Error ? error.message : "Failed to check job status."
        );
      }
    }, 2000);

    return () => window.clearInterval(timerId);
  }, [authenticatedUser, job, loadRecentRecipes]);

  function validateField(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) {
      return "Please paste an English YouTube cooking video URL.";
    }
    if (!extractYouTubeVideoId(trimmed)) {
      return "Please enter a valid youtube.com or youtu.be link.";
    }
    return null;
  }

  async function startJob(targetUrl: string, forceRefresh = false) {
    setValidationError(null);
    setIsSubmitting(true);
    setReadyRecipeId(null);
    try {
      const createdJob = await createRecipeJob(targetUrl, forceRefresh);
      setJob(createdJob);
      if (createdJob.status === "COMPLETED" && createdJob.recipe_id) {
        const loadedRecipe = await fetchRecipe(createdJob.recipe_id);
        setReadyRecipeId(loadedRecipe.id);
        setYoutubeUrl("");
        setHasInteracted(false);
        await loadRecentRecipes(loadedRecipe.id);
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        setAuthenticatedUser(null);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setHasInteracted(true);
    const error = validateField(youtubeUrl);
    if (error) {
      setValidationError(error);
      inputRef.current?.focus();
      return;
    }
    await startJob(youtubeUrl.trim(), false);
  }

  function handleReset() {
    setYoutubeUrl("");
    setHasInteracted(false);
    setValidationError(null);
    setJob(null);
    setReadyRecipeId(null);
    inputRef.current?.focus();
  }

  function handleSignOut() {
    clearStoredAuthToken();
    setAuthenticatedUser(null);
    setJob(null);
    setReadyRecipeId(null);
    setRecentRecipes([]);
    setSelectedRecipeId(null);
  }

  async function handleDeleteRecipe(recipeId: string) {
    setValidationError(null);
    setIsDeleting(true);
    try {
      await deleteRecipe(recipeId);
      setRecentRecipes((previous) => {
        const remaining = previous.filter((item) => item.id !== recipeId);
        setSelectedRecipeId((currentSelected) =>
          currentSelected === recipeId ? (remaining[0]?.id ?? null) : currentSelected
        );
        return remaining;
      });
      if (readyRecipeId === recipeId) {
        setReadyRecipeId(null);
      }
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        setAuthenticatedUser(null);
        return;
      }
      setValidationError(
        error instanceof Error
          ? error.message
          : "Could not delete this guide. Please try again."
      );
    } finally {
      setIsDeleting(false);
    }
  }

  function buildShareUrl(recipe: RecipeResponse): string {
    const relativePath = `/r/${recipe.id}`;
    const fullUrl = shareBaseUrl ? `${shareBaseUrl}${relativePath}` : relativePath;
    return buildWhatsAppShareUrl(recipe.title_si, fullUrl);
  }

  if (isCheckingAuth) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-12">
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border bg-surface p-6 text-center text-sm font-medium text-muted-foreground"
        >
          Checking session...
        </div>
      </main>
    );
  }

  if (!authenticatedUser) {
    return (
      <LoginForm
        onLoginSuccess={(username) => {
          setAuthenticatedUser(username);
        }}
      />
    );
  }

  const isProcessing =
    job !== null && job.status !== "COMPLETED" && job.status !== "FAILED";
  const activeStageIndex = job ? getStageIndex(job.status) : 0;
  const activeProgressValue =
    PROGRESS_STAGES[Math.min(activeStageIndex, PROGRESS_STAGES.length - 1)]
      .progressValue;
  const processingVideoId = job ? extractYouTubeVideoId(job.youtube_url) : null;

  const activeRecipe =
    recentRecipes.find((item) => item.id === selectedRecipeId) ??
    recentRecipes[0] ??
    null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 bg-background px-4 py-5 sm:px-6 sm:py-6 lg:flex-row lg:items-start">
      <aside className="flex w-full shrink-0 flex-col gap-5 lg:w-[270px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-normal tracking-tight text-foreground">
              Muluthangeya
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Welcome, {authenticatedUser}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
          >
            Sign out
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-normal tracking-tight text-foreground">
            Overview
          </h1>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span
              aria-hidden="true"
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                isProcessing ? "bg-warning" : "bg-success"
              }`}
            />
            <span>
              {isProcessing
                ? "Converting video"
                : `${recentRecipes.length} ${
                    recentRecipes.length === 1 ? "guide ready" : "guides ready"
                  }`}
            </span>
          </p>
        </div>

        <section
          aria-labelledby="library-heading"
          className="rounded-xl border border-border bg-surface p-3"
        >
          <div className="mb-2.5 flex items-center justify-between px-1">
            <h2
              id="library-heading"
              className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              Saved guides
            </h2>
            <span className="text-xs text-muted-foreground">
              {recentRecipes.length}
            </span>
          </div>

          {recentRecipes.length === 0 ? (
            <p className="rounded-lg border border-border bg-surface-card p-3 text-xs text-muted-foreground">
              Converted recipes appear here for reopening and sharing.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {recentRecipes.map((item) => {
                const isSelected = activeRecipe?.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedRecipeId(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg border p-2 text-left ${
                        isSelected
                          ? "border-border-strong bg-surface-card"
                          : "border-transparent bg-transparent hover:bg-surface-elevated"
                      }`}
                    >
                      <div className="relative aspect-video w-16 shrink-0 overflow-hidden rounded-md border border-border">
                        <YouTubeThumbnail
                          videoId={item.youtube_video_id}
                          alt={item.title_en}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          lang="si"
                          className="truncate text-sm font-medium text-foreground"
                        >
                          {item.title_si}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.title_en}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.steps.length} steps
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div className="grid gap-3.5 md:grid-cols-[1fr_auto]">
          <section
            aria-label="Create new kitchen guide"
            className="rounded-xl border border-border bg-surface p-3.5"
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              New kitchen guide
            </p>
            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <label htmlFor={urlInputId} className="visually-hidden">
                YouTube cooking video URL
              </label>
              <input
                ref={inputRef}
                id={urlInputId}
                name="youtube_url"
                type="url"
                value={youtubeUrl}
                onChange={(event) => {
                  setYoutubeUrl(event.target.value);
                  if (validationError) {
                    setValidationError(null);
                  }
                }}
                onBlur={() => {
                  if (hasInteracted || youtubeUrl.trim().length > 0) {
                    setValidationError(validateField(youtubeUrl));
                  }
                }}
                placeholder="Paste YouTube recipe link..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                required
                aria-invalid={validationError ? "true" : undefined}
                aria-describedby={validationError ? errorTextId : undefined}
                disabled={isSubmitting || isProcessing}
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-card px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSubmitting || isProcessing}
                className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                {isSubmitting
                  ? "Starting..."
                  : isProcessing
                  ? "Processing..."
                  : "Create Guide"}
              </button>
            </form>

            {validationError && (
              <p
                id={errorTextId}
                role="alert"
                className="mt-2 flex items-center gap-2 text-xs font-medium text-destructive"
              >
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>{validationError}</span>
              </p>
            )}
          </section>

          {activeRecipe && !isProcessing && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="flex flex-col justify-between rounded-xl border border-border bg-surface px-4 py-3">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Servings
                </span>
                <span className="mt-1 text-3xl font-light tabular-nums text-foreground">
                  {activeRecipe.base_servings}
                </span>
              </div>
              <div className="flex flex-col justify-between rounded-xl border border-border bg-surface px-4 py-3">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Items
                </span>
                <span className="mt-1 text-3xl font-light tabular-nums text-foreground">
                  {activeRecipe.ingredients.length}
                </span>
              </div>
              <div className="flex flex-col justify-between rounded-xl border border-border bg-surface px-4 py-3">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Steps
                </span>
                <span className="mt-1 text-3xl font-light tabular-nums text-foreground">
                  {activeRecipe.steps.length}
                </span>
              </div>
            </div>
          )}
        </div>

        {job && job.status === "FAILED" && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle p-4 text-destructive sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-medium">Conversion failed</h2>
                <p className="text-sm">
                  {job.error_message ||
                    "Could not process this YouTube video. Please verify the link and try again."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-destructive/40 bg-surface-card px-3.5 py-1.5 text-xs font-medium text-destructive hover:opacity-90"
            >
              Try another video
            </button>
          </div>
        )}

        {isProcessing && job ? (
          <div
            aria-live="polite"
            className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 sm:p-5"
          >
            <div className="relative aspect-video overflow-hidden rounded-lg border border-border bg-surface-elevated">
              {processingVideoId && (
                <YouTubeThumbnail
                  videoId={processingVideoId}
                  alt="YouTube cooking video preview"
                  priority
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                Building your Sinhala audio guide
              </span>
              <span className="text-sm font-normal tabular-nums text-muted-foreground">
                {activeProgressValue}%
              </span>
            </div>

            <progress
              max={100}
              value={activeProgressValue}
              className="h-1.5 w-full accent-primary"
            />

            <ol className="grid gap-2 sm:grid-cols-3">
              {PROGRESS_STAGES.map((stage, index) => {
                const isDone = index < activeStageIndex;
                const isCurrent = index === activeStageIndex;
                return (
                  <li
                    key={stage.status}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium ${
                      isCurrent
                        ? "border-border-strong bg-surface-card text-foreground"
                        : isDone
                        ? "border-success/30 bg-success-subtle text-success"
                        : "border-border bg-surface-elevated text-muted-foreground"
                    }`}
                  >
                    <span>{stage.label}</span>
                    <span>
                      {isDone ? "Done" : isCurrent ? "Active" : "Queued"}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : activeRecipe ? (
          <div
            aria-live="polite"
            className="grid gap-3.5 xl:grid-cols-[1.35fr_0.65fr]"
          >
            <article className="flex flex-col gap-3.5 rounded-xl border border-border bg-surface p-3.5 sm:p-4">
              <YouTubePlayer
                videoId={activeRecipe.youtube_video_id}
                title={activeRecipe.title_en}
              />

              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2
                    lang="si"
                    className="text-2xl font-normal tracking-tight text-foreground sm:text-3xl"
                  >
                    {activeRecipe.title_si}
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {activeRecipe.title_en} · {activeRecipe.cooking_method}
                  </p>
                </div>

                {readyRecipeId === activeRecipe.id && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-success-subtle px-2.5 py-1 text-xs font-medium text-success">
                    <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>Ready</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href={`/r/${activeRecipe.id}`}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
                >
                  <PlayIcon className="h-4 w-4 shrink-0" />
                  <span>Open Chef View</span>
                </Link>

                <a
                  href={buildShareUrl(activeRecipe)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-success px-5 py-2 text-sm font-medium text-success-foreground hover:opacity-90"
                >
                  <ShareIcon className="h-4 w-4 shrink-0" />
                  <span>Share on WhatsApp</span>
                </a>

                <button
                  type="button"
                  disabled={isSubmitting || isProcessing || isDeleting}
                  onClick={() => void startJob(activeRecipe.youtube_url, true)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-card px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-elevated disabled:opacity-50"
                >
                  <ReplayIcon className="h-4 w-4 shrink-0" />
                  <span>Regenerate Audio</span>
                </button>

                <button
                  type="button"
                  disabled={isSubmitting || isProcessing || isDeleting}
                  onClick={() => void handleDeleteRecipe(activeRecipe.id)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-card px-4 py-2 text-sm font-medium text-destructive hover:bg-destructive-subtle disabled:opacity-50"
                >
                  <span>{isDeleting ? "Deleting..." : "Delete"}</span>
                </button>
              </div>
            </article>

            <section
              aria-label="Recipe ingredients summary"
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Ingredients
                </h3>
                <span className="text-xs text-muted-foreground">
                  {activeRecipe.ingredients.length} total
                </span>
              </div>

              <ul className="divide-y divide-border">
                {activeRecipe.ingredients.map((ingredient) => (
                  <li
                    key={ingredient.id}
                    lang="si"
                    className="flex items-baseline justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-sm text-foreground">
                      {ingredient.name_si}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">
                      {ingredient.display_quantity_si}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="flex min-h-72 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-surface p-8 text-center">
            <h2 className="text-lg font-normal text-foreground">
              No kitchen guides yet
            </h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Paste an English YouTube cooking video URL above to extract clean
              steps, convert units to metric, and generate Sinhala audio.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
