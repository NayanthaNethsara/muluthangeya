"use client";

import Link from "next/link";
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { AlertIcon, CheckIcon, ShareIcon } from "@/components/Icons";
import {
  JobResponse,
  JobStatus,
  RecipeResponse,
  buildWhatsAppShareUrl,
  createRecipeJob,
  fetchJobStatus,
  fetchRecipe,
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

function isValidYouTubeUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com")
    );
  } catch {
    return false;
  }
}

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
  const helpTextId = useId();
  const errorTextId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [hasInteracted, setHasInteracted] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [shareBaseUrl, setShareBaseUrl] = useState("");

  useEffect(() => {
    setShareBaseUrl(window.location.origin);
  }, []);

  useEffect(() => {
    if (!job || job.status === "COMPLETED" || job.status === "FAILED") {
      return;
    }

    const timerId = window.setInterval(async () => {
      try {
        const updatedJob = await fetchJobStatus(job.id);
        setJob(updatedJob);
        if (updatedJob.status === "COMPLETED" && updatedJob.recipe_id) {
          const loadedRecipe = await fetchRecipe(updatedJob.recipe_id);
          setRecipe(loadedRecipe);
        }
      } catch (error) {
        setValidationError(
          error instanceof Error ? error.message : "Failed to check job status."
        );
      }
    }, 2000);

    return () => window.clearInterval(timerId);
  }, [job]);

  function validateField(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) {
      return "Please paste an English YouTube cooking video URL.";
    }
    if (!isValidYouTubeUrl(trimmed)) {
      return "Please enter a valid youtube.com or youtu.be link.";
    }
    return null;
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

    setValidationError(null);
    setIsSubmitting(true);
    setRecipe(null);
    try {
      const createdJob = await createRecipeJob(youtubeUrl.trim());
      setJob(createdJob);
      if (createdJob.status === "COMPLETED" && createdJob.recipe_id) {
        const loadedRecipe = await fetchRecipe(createdJob.recipe_id);
        setRecipe(loadedRecipe);
      }
    } catch (error) {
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
    setHasInteracted(false);
    setValidationError(null);
    setJob(null);
    setRecipe(null);
    inputRef.current?.focus();
  }

  const isProcessing =
    job !== null && job.status !== "COMPLETED" && job.status !== "FAILED";
  const activeStageIndex = job ? getStageIndex(job.status) : 0;
  const activeProgressValue =
    PROGRESS_STAGES[Math.min(activeStageIndex, PROGRESS_STAGES.length - 1)]
      .progressValue;

  const chefRelativePath = recipe ? `/r/${recipe.id}` : "";
  const fullRecipeShareUrl =
    recipe && shareBaseUrl
      ? `${shareBaseUrl}${chefRelativePath}`
      : chefRelativePath;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-8 flex flex-col gap-2">
        <span className="inline-flex w-fit rounded-full border border-border bg-surface-elevated px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Muluthangeya
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Send a Sinhala voice recipe to your kitchen
        </h1>
        <p className="text-base text-muted-foreground">
          Paste any English YouTube cooking video. Muluthangeya converts units
          to metric, maps ingredients to Sri Lankan equivalents, and generates
          spoken Sinhala audio you can share on WhatsApp.
        </p>
      </header>

      <main className="flex flex-1 flex-col gap-6">
        <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label
                htmlFor={urlInputId}
                className="text-sm font-semibold text-foreground"
              >
                YouTube cooking video URL
              </label>
              <span id={helpTextId} className="text-sm text-muted-foreground">
                Supports youtube.com/watch, youtu.be, and youtube.com/shorts links.
              </span>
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
                placeholder="https://www.youtube.com/watch?v=..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                required
                aria-invalid={validationError ? "true" : undefined}
                aria-describedby={
                  validationError ? `${helpTextId} ${errorTextId}` : helpTextId
                }
                disabled={isSubmitting || isProcessing}
                className="min-h-12 w-full rounded-xl border border-border bg-background px-4 py-3 text-foreground placeholder:text-muted-foreground disabled:opacity-60"
              />
              {validationError && (
                <p
                  id={errorTextId}
                  role="alert"
                  className="flex items-center gap-2 text-sm font-medium text-destructive"
                >
                  <AlertIcon className="h-4 w-4 shrink-0" />
                  <span>{validationError}</span>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isProcessing}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-60"
            >
              {isSubmitting
                ? "Starting conversion..."
                : isProcessing
                ? "Preparing Sinhala kitchen guide..."
                : "Convert to Sinhala Kitchen Guide"}
            </button>
          </form>
        </section>

        {isProcessing && job && (
          <section
            aria-live="polite"
            className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-foreground">
                Preparing recipe audio
              </h2>
              <span className="text-sm font-medium text-muted-foreground">
                {activeProgressValue}%
              </span>
            </div>

            <progress
              max={100}
              value={activeProgressValue}
              className="h-2.5 w-full overflow-hidden rounded-full accent-primary"
            />

            <ol className="flex flex-col gap-2.5">
              {PROGRESS_STAGES.map((stage, index) => {
                const isDone = index < activeStageIndex;
                const isCurrent = index === activeStageIndex;
                return (
                  <li
                    key={stage.status}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium ${
                      isCurrent
                        ? "border-primary bg-primary-subtle text-primary"
                        : isDone
                        ? "border-success bg-success-subtle text-success"
                        : "border-border bg-surface-elevated text-muted-foreground"
                    }`}
                  >
                    <span>{stage.label}</span>
                    <span>
                      {isDone ? "Done" : isCurrent ? "In progress" : "Waiting"}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {job && job.status === "FAILED" && (
          <section
            role="alert"
            className="flex flex-col gap-3 rounded-2xl border border-destructive bg-destructive-subtle p-5 text-destructive"
          >
            <div className="flex items-start gap-2.5">
              <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-bold">Conversion failed</h2>
                <p className="text-sm">
                  {job.error_message ||
                    "We could not process this YouTube video. Please verify the link and try again."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex min-h-11 w-fit items-center rounded-xl border border-destructive bg-surface px-4 py-2 text-sm font-semibold text-destructive hover:opacity-90"
            >
              Try another video
            </button>
          </section>
        )}

        {recipe && job?.status === "COMPLETED" && (
          <section
            aria-live="polite"
            className="flex flex-col gap-5 rounded-2xl border border-success bg-surface p-5 sm:p-6"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-success">
              <CheckIcon className="h-5 w-5 shrink-0" />
              <span>Ready to share</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <h2 lang="si" className="text-2xl font-bold text-foreground">
                {recipe.title_si}
              </h2>
              <p className="text-sm text-muted-foreground">{recipe.title_en}</p>
            </div>

            <dl className="grid grid-cols-3 gap-3 rounded-xl border border-border bg-surface-elevated p-3.5 text-center">
              <div>
                <dt className="text-xs text-muted-foreground">Servings</dt>
                <dd className="text-base font-bold text-foreground">
                  {recipe.base_servings}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Ingredients</dt>
                <dd className="text-base font-bold text-foreground">
                  {recipe.ingredients.length}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Steps</dt>
                <dd className="text-base font-bold text-foreground">
                  {recipe.steps.length}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-3">
              <a
                href={buildWhatsAppShareUrl(recipe.title_si, fullRecipeShareUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-success px-5 py-3 text-base font-bold text-success-foreground hover:opacity-95"
              >
                <ShareIcon className="h-5 w-5 shrink-0" />
                <span>Share on WhatsApp</span>
              </a>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Link
                  href={chefRelativePath}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
                >
                  Open Chef View
                </Link>
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
                >
                  Convert Another Video
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
