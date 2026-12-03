"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ChefHat,
  ClipboardPaste,
  Link2,
  LogOut,
  Play,
  PlayCircle,
  Share2,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { MuluthangeyaLogo } from "@/components/brand/MuluthangeyaLogo";
import { YouTubeThumbnail } from "@/components/media/YouTubeThumbnail";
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
      <main className="studio-backdrop mx-auto flex min-h-dvh w-full flex-col items-center justify-center bg-background px-4 py-12">
        <div className="flex w-full max-w-xs flex-col items-center gap-4 text-center">
          <MuluthangeyaLogo className="mx-auto h-16 w-auto" />
          <div
            role="status"
            aria-live="polite"
            className="card-elevated inline-flex items-center gap-2.5 rounded-full px-4 py-2 text-xs font-medium text-muted-foreground"
          >
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground" />
            <span>Checking session...</span>
          </div>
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
    <div className="studio-backdrop flex min-h-dvh flex-col bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 pt-6 pb-3 sm:px-6">
        <div className="flex items-center">
          <MuluthangeyaLogo className="h-14 w-auto sm:h-16" />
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
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pt-6 pb-14 sm:px-6 sm:pt-10">
        <div className="mb-5">
          <span className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success-subtle/60 px-2.5 py-0.5 text-[11px] font-semibold text-success">
            <ChefHat className="h-3.5 w-3.5 text-success" />
            <span>Sinhala Recipe Studio</span>
          </span>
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
            <div className="relative flex items-center rounded-2xl border border-border-strong/75 bg-surface-card shadow-sm transition-all focus-within:border-primary focus-within:shadow-md">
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
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-all disabled:cursor-not-allowed ${
                      isSelected
                        ? "bg-primary font-medium text-primary-foreground shadow-xs"
                        : "border border-border bg-surface-card text-muted-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] hover:border-border-strong hover:text-foreground"
                    }`}
                  >
                    <Play className="h-2.5 w-2.5 fill-current opacity-70" />
                    <span>{sample.label}</span>
                  </button>
                );
              })}
            </div>

            {!verifiedVideo && (
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-card/85 px-3 py-2 shadow-[0_1px_2px_rgba(24,24,27,0.02)]">
                  <PlayCircle className="h-4 w-4 shrink-0 text-destructive" />
                  <span className="text-xs font-medium text-muted-foreground">
                    Paste any cooking link
                  </span>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-card/85 px-3 py-2 shadow-[0_1px_2px_rgba(24,24,27,0.02)]">
                  <Volume2 className="h-4 w-4 shrink-0 text-success" />
                  <span className="text-xs font-medium text-muted-foreground">
                    Get Sinhala steps &amp; voice
                  </span>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-card/85 px-3 py-2 shadow-[0_1px_2px_rgba(24,24,27,0.02)]">
                  <Share2 className="h-4 w-4 shrink-0 text-warning" />
                  <span className="text-xs font-medium text-muted-foreground">
                    Share via WhatsApp
                  </span>
                </div>
              </div>
            )}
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

        {recentRecipes.length > 0 && (
          <section aria-label="Recent Recipes" className="mt-10">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Recent Recipes
              </h2>
              <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[11px] font-semibold text-foreground">
                {recentRecipes.length}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {recentRecipes.map((recipe) => {
                const isDeletingThis = deletingRecipeId === recipe.id;
                const displayTitle = recipe.title_en || recipe.title_si;
                const metaLine = [
                  recipe.channel_name,
                  `${recipe.steps.length} steps`,
                  `${recipe.current_servings ?? recipe.base_servings} servings`,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <div
                    key={recipe.id}
                    className="card-elevated group relative flex items-center gap-3 rounded-2xl p-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md"
                  >
                    <Link
                      href={buildRecipePagePath(recipe.id, recipe.share_token)}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <div className="relative h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-surface-strong">
                        <YouTubeThumbnail
                          videoId={recipe.youtube_video_id}
                          alt={displayTitle}
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-media-scrim/0 opacity-0 transition-opacity duration-150 group-hover:bg-media-scrim/35 group-hover:opacity-100"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-card/95 text-foreground shadow-sm">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </span>
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {displayTitle}
                        </p>
                        {recipe.title_en && (
                          <p className="font-sinhala mt-0.5 truncate text-xs text-muted-foreground">
                            {recipe.title_si}
                          </p>
                        )}
                        <p className="mt-1.5 truncate text-[11px] text-subtle-foreground">
                          {metaLine}
                        </p>
                      </div>
                    </Link>

                    <div className="flex shrink-0 flex-col items-center gap-1.5 pr-1">
                      <Link
                        href={buildRecipePagePath(recipe.id, recipe.share_token)}
                        aria-label={`Open ${displayTitle}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors group-hover:text-foreground"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        disabled={isDeletingThis}
                        onClick={() => void handleDeleteRecipe(recipe.id)}
                        aria-label={`Delete ${displayTitle}`}
                        title="Delete recipe"
                        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-subtle-foreground transition-colors hover:bg-destructive-subtle hover:text-destructive disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
