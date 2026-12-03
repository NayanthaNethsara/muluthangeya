"use client";

import Link from "next/link";
import { AlertCircle, ArrowRight, ClipboardPaste, Link2, X } from "lucide-react";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { useAuthSession } from "@/features/auth/hooks/useAuthSession";
import { useSenderStudio } from "@/features/sender/hooks/useSenderStudio";
import { buildRecipePagePath } from "@/lib/share";
import { SAMPLE_RECIPE_VIDEOS } from "@/lib/youtube";
import { AgentStatusOrb } from "./AgentStatusOrb";
import { VideoVerificationCard } from "./VideoVerificationCard";

export function SenderStudio() {
  const {
    authenticatedUser,
    isCheckingAuth,
    handleLoginSuccess,
    handleSignOut,
    handleSessionExpired,
  } = useAuthSession();

  const {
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
  } = useSenderStudio({
    authenticatedUser,
    onUnauthorized: handleSessionExpired,
  });

  if (isCheckingAuth) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-12">
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-surface p-6 text-center text-sm font-medium text-muted-foreground"
        >
          Checking session...
        </div>
      </main>
    );
  }

  if (!authenticatedUser) {
    return <LoginForm onLoginSuccess={handleLoginSuccess} />;
  }

  const isBusy = isSubmitting || isProcessing;
  const activeError =
    validationError ||
    (job?.status === "FAILED"
      ? job.error_message ||
        "Could not process this YouTube video. Please verify the link and try again."
      : null);

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 pt-5 pb-2 sm:px-6">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold tracking-tight text-foreground">
            Muluthangeya
          </span>
          <span className="font-sinhala text-xs font-medium text-muted-foreground">
            · මුළුතැන්ගෙය
          </span>
        </div>

        <div className="flex items-center gap-3">
          <AgentStatusOrb
            status={agentStatus}
            customMessage={agentCustomMessage}
          />
          <button
            type="button"
            onClick={() => {
              handleSignOut();
              clearSessionState();
            }}
            className="cursor-pointer rounded-xl bg-surface-elevated px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-5 sm:px-6 sm:py-8">
        <div className="mb-5">
          <h1 className="text-2xl font-bold leading-snug tracking-tight text-foreground sm:text-3xl">
            Share YouTube recipes in Sinhala
          </h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Paste a cooking video link to verify it and generate a clean public
            page with Sinhala steps, voice playback, and AI kitchen chat.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <div className="relative flex items-center rounded-2xl bg-surface-elevated transition-colors focus-within:bg-surface-strong">
              <div className="pointer-events-none pr-2 pl-3.5 text-muted-foreground">
                <Link2 className="h-4 w-4" />
              </div>
              <input
                ref={inputRef}
                id="youtube-url-input"
                type="url"
                value={youtubeUrl}
                disabled={isBusy}
                onChange={(event) => handleUrlChange(event.target.value)}
                placeholder="Paste YouTube URL (youtube.com/watch?v=...)"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label="YouTube Video URL"
                className="w-full bg-transparent py-3.5 pr-20 text-base text-foreground placeholder:text-subtle-foreground focus:outline-none disabled:opacity-60 sm:text-sm"
              />
              {youtubeUrl ? (
                !isBusy && (
                  <button
                    type="button"
                    onClick={handleReset}
                    aria-label="Clear URL"
                    className="absolute right-2 cursor-pointer rounded-xl p-2 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePasteFromClipboard()}
                  className="absolute right-2 inline-flex cursor-pointer items-center gap-1 rounded-xl bg-surface-strong px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Paste</span>
                </button>
              )}
            </div>

            <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="mr-0.5 shrink-0 text-xs text-subtle-foreground">
                Samples:
              </span>
              {SAMPLE_RECIPE_VIDEOS.map((sample) => {
                const isSelected = verifiedVideo?.videoId === sample.videoId;
                return (
                  <button
                    key={sample.videoId}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSelectSample(sample.url)}
                    className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs transition-all disabled:cursor-not-allowed ${
                      isSelected
                        ? "bg-primary font-medium text-primary-foreground"
                        : "bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    {sample.label}
                  </button>
                );
              })}
            </div>
          </div>

          {activeError && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-2xl bg-destructive-subtle p-4 text-destructive sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-xs font-medium leading-relaxed">
                  {activeError}
                </p>
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex shrink-0 cursor-pointer items-center rounded-xl bg-surface-card px-3 py-1.5 text-xs font-semibold text-destructive transition-opacity hover:opacity-90"
              >
                Try another video
              </button>
            </div>
          )}

          {verifiedVideo && (
            <VideoVerificationCard
              video={verifiedVideo}
              homeownerNote={homeownerNote}
              previewEmbedInCard={previewEmbedInCard}
              isSubmitting={isSubmitting}
              isProcessing={isProcessing}
              job={job}
              onChangeHomeownerNote={setHomeownerNote}
              onTogglePreviewEmbed={setPreviewEmbedInCard}
            />
          )}
        </form>
      </main>

      <footer className="mx-auto w-full max-w-3xl px-4 pt-2 pb-5 sm:px-6">
        {recentRecipes.length > 0 && (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            <span className="shrink-0 text-xs text-subtle-foreground">
              Recent:
            </span>
            {recentRecipes.map((recipe) => {
              const isDeletingThis = deletingRecipeId === recipe.id;
              return (
                <div
                  key={recipe.id}
                  className="inline-flex shrink-0 items-center rounded-full bg-surface text-xs text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
                >
                  <Link
                    href={buildRecipePagePath(recipe.id, recipe.share_token)}
                    className="inline-flex items-center gap-1.5 py-1 pr-1.5 pl-3"
                  >
                    <span className="max-w-[160px] truncate">
                      {recipe.title_en || recipe.title_si}
                    </span>
                    <ArrowRight className="h-3 w-3 opacity-60" />
                  </Link>
                  <button
                    type="button"
                    disabled={isDeletingThis}
                    onClick={() => void handleDeleteRecipe(recipe.id)}
                    aria-label={`Delete ${recipe.title_en || recipe.title_si}`}
                    className="mr-1.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-subtle-foreground transition-colors hover:bg-destructive-subtle hover:text-destructive disabled:opacity-50"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </footer>
    </div>
  );
}
