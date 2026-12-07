"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Languages,
  List,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Share2,
  Sparkles,
  Type,
  Video,
  Volume2,
} from "lucide-react";
import { MuluthangeyaLogo } from "@/components/brand/MuluthangeyaLogo";
import { SinhalaAudioPlayer } from "@/components/media/SinhalaAudioPlayer";
import { YouTubePlayer } from "@/components/media/YouTubePlayer";
import { useChefGuide } from "@/features/chef/hooks/useChefGuide";
import { useKitchenAiChat } from "@/features/chef/hooks/useKitchenAiChat";
import { useWakeLock } from "@/features/chef/hooks/useWakeLock";
import { buildRecipePagePath, buildWhatsAppShareUrl } from "@/lib/share";
import { formatTimestamp } from "@/lib/youtube";
import { LocalizedStep } from "@/types";
import { KitchenAiChatSheet } from "./KitchenAiChatSheet";

interface ChefGuideViewProps {
  recipeId: string;
  shareToken: string;
}

const subscribeNoop = () => () => {};

const QUICK_ADJUST_BUTTONS = [
  {
    id: "mild",
    label: "මිරිස් අඩු · Mild",
    prompt: "මිරිස් සහ සැර අඩු කරන්න (Make it mild)",
  },
  {
    id: "double",
    label: "ප්‍රමාණය ×2",
    prompt: "අමුද්‍රව්‍ය ප්‍රමාණය දෙගුණ කරන්න (Double recipe portions)",
  },
  {
    id: "swaps",
    label: "ආදේශක? · Swaps",
    prompt: "මෙහි අමුද්‍රව්‍ය වෙනුවට ගත හැකි ලංකාවේ ආදේශක මොනවාද?",
  },
] as const;

function StepProvenanceBadges({ step }: { step: LocalizedStep }) {
  if (!step.is_inferred && !step.has_estimated_params) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {step.is_inferred && (
        <span className="font-sinhala inline-flex items-center rounded-full bg-surface-elevated px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
          වීඩියෝවේ නොපෙන්වූ සූදානම · Added Prep
        </span>
      )}
      {step.has_estimated_params && (
        <span className="font-sinhala inline-flex items-center rounded-full bg-warning-subtle px-2.5 py-0.5 text-[11px] font-semibold text-warning">
          දළ උෂ්ණත්වය/වේලාව · Approx temp/time
        </span>
      )}
    </div>
  );
}

export function ChefGuideView({ recipeId, shareToken }: ChefGuideViewProps) {
  const {
    recipe,
    homeownerNote,
    displayedIngredients,
    displayedSteps,
    currentServings,
    appliedChanges,
    isModified,
    isResetting,
    viewMode,
    cookStage,
    checkedIngredientIds,
    isVideoExpanded,
    selectedTrack,
    playTrigger,
    isMainPlaying,
    activePlayerId,
    videoStartSeconds,
    videoPlayTrigger,
    largeSinhalaText,
    showEnglishRef,
    isAiChatOpen,
    isLoading,
    errorMessage,
    guidedStepObj,
    currentStepForAsk,
    activeAudioUrl,
    activeAudioTitle,
    activeAudioSubtitle,
    hasPrevTrack,
    hasNextTrack,
    setViewMode,
    setIsMainPlaying,
    setLargeSinhalaText,
    setShowEnglishRef,
    setIsAiChatOpen,
    toggleIngredientChecked,
    handleGoToPrep,
    handleGoToStepIndex,
    handleNextStage,
    handlePrevStage,
    handleOpenStepVideo,
    toggleVideoExpanded,
    handleActivatePlayer,
    handleScaleServings,
    handleUpdateRecipe,
    handleApplyRestoredRecipe,
    handleResetChanges,
    handleSeekVideoOnly,
    handleStepSeekVideo,
    handleVideoPlayStart,
    handleVideoTimeUpdate,
    handlePlayTrack,
    handlePrevTrack,
    handleNextTrack,
    handleRestartAudio,
    handleTrackEnded,
  } = useChefGuide(recipeId, shareToken);

  const wakeLock = useWakeLock(Boolean(recipe));
  const activeShareToken = recipe?.share_token || shareToken;

  const chat = useKitchenAiChat({
    recipeId,
    shareToken: activeShareToken,
    currentStep: currentStepForAsk,
    currentServings,
    onScaleServings: handleScaleServings,
    onUpdateRecipe: handleUpdateRecipe,
    onApplyRestoredRecipe: handleApplyRestoredRecipe,
    onResetChanges: handleResetChanges,
  });

  const [copied, setCopied] = useState(false);
  const [copyStatusText, setCopyStatusText] = useState("");
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef("");

  const shareOrigin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => ""
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function handleQuickAdjust(prompt: string) {
    setIsAiChatOpen(true);
    void chat.submitQuestion({ text: prompt });
  }

  function getAbsoluteShareUrl() {
    const path = buildRecipePagePath(recipe?.id || recipeId, activeShareToken);
    const origin =
      shareOrigin ||
      (typeof window !== "undefined" ? window.location.origin : "");
    return origin ? `${origin}${path}` : path;
  }

  async function handleCopyShareLink() {
    const urlToCopy = getAbsoluteShareUrl();
    if (!urlToCopy) {
      return;
    }

    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }

    let message = "Copied";
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopied(true);
    } catch {
      message = "Copy failed";
      setCopied(false);
    }

    if (message === lastAnnouncementRef.current) {
      message += "\u00A0";
    }
    lastAnnouncementRef.current = message;
    setCopyStatusText(message);

    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      setCopyStatusText("");
    }, 2400);
  }

  async function handleNativeOrCopyShare() {
    const urlToShare = getAbsoluteShareUrl();
    if (
      urlToShare &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title: recipe?.title_en || recipe?.title_si || "Muluthangeya Recipe",
          url: urlToShare,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    await handleCopyShareLink();
  }

  if (isLoading) {
    return (
      <div className="studio-backdrop flex min-h-dvh items-center justify-center bg-background p-6">
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 text-sm text-muted-foreground"
        >
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground" />
          <span lang="si" className="font-sinhala">
            සිංහල පිටුව විවෘත වෙමින් පවතී...
          </span>
        </div>
      </div>
    );
  }

  if (errorMessage || !recipe) {
    return (
      <main
        lang="si"
        className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-4 bg-background px-4 py-12"
      >
        <div
          role="alert"
          className="flex flex-col gap-4 rounded-2xl bg-destructive-subtle p-6 text-destructive"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h1 className="font-sinhala text-xl font-semibold">
              වට්ටෝරුව හමු නොවීය
            </h1>
          </div>
          <p className="font-sinhala text-sm leading-relaxed">
            {errorMessage || "මෙම වට්ටෝරුව සොයාගැනීමට නොහැකි විය."}
          </p>
          <Link
            href="/"
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl bg-surface-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="font-sinhala">මුල් පිටුවට</span>
          </Link>
        </div>
      </main>
    );
  }

  const primaryTitle = recipe.title_en || recipe.title_si;
  const subtitleParts = [
    recipe.title_en ? recipe.title_si : null,
    recipe.cooking_method,
    `${currentServings} servings`,
    `${displayedSteps.length} steps`,
  ]
    .filter(Boolean)
    .join(" · ");

  const sharePath = buildRecipePagePath(recipe.id, activeShareToken);
  const resolvedShareUrl = shareOrigin
    ? `${shareOrigin}${sharePath}`
    : sharePath;
  const whatsappUrl = buildWhatsAppShareUrl(primaryTitle, resolvedShareUrl);
  const totalSteps = displayedSteps.length;
  const hasAppliedChanges = appliedChanges.length > 0;
  const isPlayingIngredients =
    selectedTrack === "ingredients" && isMainPlaying;

  const firstVideoStep = displayedSteps.find((step) => !step.is_inferred);
  const initialVideoStartSeconds = firstVideoStep?.timestamp_seconds ?? 0;

  const progressMax = Math.max(1, totalSteps + 1);
  const progressValue =
    cookStage === "prep"
      ? 1
      : typeof cookStage === "number"
        ? Math.min(progressMax, cookStage + 2)
        : progressMax;

  const isOnFinalStep =
    typeof cookStage === "number" && cookStage >= totalSteps - 1;

  const stepTextSizeClass = largeSinhalaText
    ? "text-[17.5px] font-medium leading-[1.75] sm:text-[19px]"
    : "text-[15px] leading-[1.7] sm:text-[16px]";

  const ingredientTextSizeClass = largeSinhalaText
    ? "text-[15px] sm:text-[15.5px]"
    : "text-[13.5px] sm:text-sm";

  const activeChangeCount =
    appliedChanges.length > 0 ? appliedChanges.length : isModified ? 1 : 0;

  const isPlayingActiveStep =
    typeof cookStage === "number" &&
    guidedStepObj &&
    selectedTrack === guidedStepObj.step_number &&
    isMainPlaying;

  return (
    <div
      lang="si"
      className="studio-backdrop min-h-dvh bg-background pb-24 text-foreground lg:pb-12"
    >
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              aria-label="Muluthangeya"
              className="inline-flex shrink-0 items-center"
            >
              <MuluthangeyaLogo className="h-9 w-auto sm:h-10" />
            </Link>

            <Link
              href="/"
              className="hidden h-8 items-center gap-1.5 rounded-xl bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground md:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>New Video</span>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div
              role="tablist"
              aria-label="Reading layout mode"
              className="inline-flex items-center rounded-xl border border-border bg-surface-elevated p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "guided"}
                onClick={() => setViewMode("guided")}
                className={`inline-flex h-7 cursor-pointer items-center rounded-lg px-2.5 text-xs font-semibold transition-colors sm:px-3 ${
                  viewMode === "guided"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="sm:hidden">Steps</span>
                <span className="hidden sm:inline">Step by step</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "overview"}
                onClick={() => setViewMode("overview")}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors sm:px-3 ${
                  viewMode === "overview"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <List className="hidden h-3.5 w-3.5 sm:inline" />
                <span className="sm:hidden">All</span>
                <span className="hidden sm:inline">All steps</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleNativeOrCopyShare()}
              className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-card px-2.5 text-xs font-semibold text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover sm:hidden"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-success" />
                  <span>Share</span>
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 text-xs font-medium text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover sm:inline-flex"
            >
              <Share2 className="h-3.5 w-3.5 text-success" />
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="hidden h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 text-xs font-medium text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover sm:inline-flex"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <span role="status" className="visually-hidden">
              {copyStatusText}
            </span>
          </div>
        </div>
      </header>

      <main className="animate-fade-slide-up mx-auto max-w-7xl px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        {/* Open editorial header (no box clutter) */}
        <div className="mb-4 space-y-2 sm:mb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl lg:text-3xl">
              {primaryTitle}
            </h1>
            {wakeLock.isActive && (
              <span className="font-sinhala inline-flex items-center rounded-full bg-success-subtle px-2.5 py-0.5 text-[11px] font-semibold text-success">
                තිරය දැල්වේ · Screen awake
              </span>
            )}
          </div>

          {subtitleParts && (
            <p className="font-sinhala text-xs text-muted-foreground sm:text-sm">
              {subtitleParts}
            </p>
          )}

          {homeownerNote && (
            <p className="font-sinhala max-w-3xl rounded-xl bg-accent-warm px-3.5 py-2 text-xs leading-relaxed text-accent-warm-foreground">
              <span className="font-semibold">සටහන · Note: </span>
              {homeownerNote}
            </p>
          )}

          {(hasAppliedChanges || isModified) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {appliedChanges.map((badge, idx) => (
                <span
                  key={idx}
                  className="font-sinhala inline-flex items-center rounded-full bg-success-subtle px-2.5 py-0.5 text-xs font-medium text-success"
                >
                  {badge}
                </span>
              ))}
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleResetChanges()}
                className="font-sinhala inline-flex cursor-pointer items-center gap-1 rounded-full bg-surface-elevated px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60"
              >
                <RotateCcw className="h-3 w-3" />
                <span>
                  {isResetting ? "පත් කරමින්..." : "Original"}
                </span>
              </button>
            </div>
          )}

          {viewMode === "guided" && (
            <div className="space-y-2 pt-1">
              <progress
                className="cook-progress"
                max={progressMax}
                value={progressValue}
                aria-label="Cooking progress"
              />

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={handleGoToPrep}
                  className={`font-sinhala inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                    cookStage === "prep"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-surface-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Prep
                </button>

                {displayedSteps.map((step, idx) => {
                  const isActiveStep = cookStage === idx;
                  const isCompletedStep =
                    (typeof cookStage === "number" && idx < cookStage) ||
                    cookStage === "done";
                  return (
                    <button
                      key={step.step_number}
                      type="button"
                      onClick={() => handleGoToStepIndex(idx)}
                      aria-label={`Step ${idx + 1}`}
                      className={`inline-flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full px-2.5 text-xs font-semibold tabular-nums transition-colors ${
                        isActiveStep
                          ? "bg-primary text-primary-foreground"
                          : isCompletedStep
                            ? "border border-success/35 bg-success-subtle text-success"
                            : "border border-border bg-surface-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Clean 2-column desktop / single-column mobile workspace */}
        <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-8">
          {/* Left column: frameless video + audio + lightweight customize row */}
          <div className="space-y-3.5 lg:sticky lg:top-20">
            {isVideoExpanded ? (
              <section aria-label="Recipe Video" className="space-y-2">
                <YouTubePlayer
                  videoId={recipe.youtube_video_id}
                  title={primaryTitle}
                  initialStartSeconds={initialVideoStartSeconds}
                  startSeconds={videoStartSeconds}
                  playTrigger={videoPlayTrigger}
                  onPlayStart={handleVideoPlayStart}
                  onTimeUpdate={handleVideoTimeUpdate}
                />
                <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
                  {viewMode === "guided" &&
                  typeof cookStage === "number" &&
                  guidedStepObj ? (
                    guidedStepObj.is_inferred ? (
                      <span className="text-muted-foreground">
                        Added prep step (not shown in video)
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenStepVideo(
                            guidedStepObj.step_number,
                            guidedStepObj.timestamp_seconds
                          )
                        }
                        className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground transition-colors hover:text-primary"
                      >
                        <PlayCircle className="h-3.5 w-3.5 text-primary" />
                        <span>
                          Jump to Step {cookStage + 1} (
                          {formatTimestamp(guidedStepObj.timestamp_seconds)})
                        </span>
                      </button>
                    )
                  ) : (
                    <span className="text-muted-foreground">
                      Original video
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={toggleVideoExpanded}
                    className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <Video className="h-3.5 w-3.5" />
                    <span>Hide video</span>
                  </button>
                </div>
              </section>
            ) : (
              <button
                type="button"
                onClick={toggleVideoExpanded}
                className="flex w-full cursor-pointer items-center justify-between rounded-2xl border border-border bg-surface-card px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
              >
                <span className="inline-flex items-center gap-2">
                  <PlayCircle className="h-4 w-4 text-primary" />
                  <span>Show YouTube video</span>
                </span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  Show
                </span>
              </button>
            )}

            <section aria-label="Sinhala Audio Playback">
              <SinhalaAudioPlayer
                src={activeAudioUrl}
                trackTitle={activeAudioTitle}
                trackSubtitle={activeAudioSubtitle}
                playerId="main-stage"
                activePlayerId={activePlayerId}
                onActivate={handleActivatePlayer}
                onPlaybackChange={setIsMainPlaying}
                playTrigger={playTrigger}
                onPrev={handlePrevTrack}
                onNext={handleNextTrack}
                onRestart={handleRestartAudio}
                onEnded={handleTrackEnded}
                hasPrev={hasPrevTrack}
                hasNext={hasNextTrack}
              />
            </section>

            {/* Lightweight desktop customization row */}
            <section
              aria-label="Adjust recipe with AI"
              className="hidden space-y-2.5 rounded-2xl border border-border/80 bg-surface-card p-3.5 lg:block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-sinhala inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-success" />
                  <span>Adjust with AI · වෙනස් කරන්න</span>
                </span>

                <button
                  type="button"
                  onClick={() => setIsAiChatOpen(true)}
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-success px-3.5 text-xs font-semibold text-success-foreground shadow-xs transition-opacity hover:opacity-95"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>Ask AI</span>
                  {activeChangeCount > 0 && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-background text-[10px] font-bold text-success">
                      {activeChangeCount}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_ADJUST_BUTTONS.map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handleQuickAdjust(btn.prompt)}
                    className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-border bg-surface-card px-3 text-xs font-medium text-foreground transition-all hover:border-border-strong hover:bg-surface-hover active:scale-95"
                  >
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Right column: focused cook workspace */}
          <div className="min-w-0 space-y-3.5 sm:space-y-4">
            {viewMode === "guided" ? (
              <>
                {cookStage === "prep" && (
                  <section
                    aria-label="Prep Ingredients"
                    className="card-elevated overflow-hidden rounded-2xl sm:rounded-3xl"
                  >
                    <div className="border-b border-border/80 px-4 py-3.5 sm:px-6 sm:py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div>
                          <h2 className="font-sinhala text-sm font-bold text-foreground sm:text-base">
                            අමුද්‍රව්‍ය සූදානම් කරගන්න · Prep Ingredients
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {checkedIngredientIds.length} of{" "}
                            {displayedIngredients.length} ready
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-pressed={largeSinhalaText}
                            onClick={() =>
                              setLargeSinhalaText((prev) => !prev)
                            }
                            title="Toggle larger Sinhala text"
                            className={`font-sinhala inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                              largeSinhalaText
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
                            }`}
                          >
                            <Type className="h-3 w-3" />
                            <span>අ+</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleNextStage}
                            className="font-sinhala hidden cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover lg:inline-flex"
                          >
                            <span>
                              {totalSteps > 0 ? "Start Step 1" : "Done"}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {recipe.summary_si && (
                        <p
                          className={`font-sinhala mt-2 leading-relaxed text-muted-foreground ${ingredientTextSizeClass}`}
                        >
                          {recipe.summary_si}
                        </p>
                      )}
                    </div>

                    <div className="divide-y divide-border/70">
                      {displayedIngredients.map((ingredient) => {
                        const isChecked = checkedIngredientIds.includes(
                          ingredient.id
                        );
                        return (
                          <button
                            key={ingredient.id}
                            type="button"
                            role="checkbox"
                            aria-checked={isChecked}
                            onClick={() =>
                              toggleIngredientChecked(ingredient.id)
                            }
                            className={`flex min-h-[46px] w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-left transition-colors sm:px-6 sm:py-3 ${
                              isChecked
                                ? "bg-success-subtle/25"
                                : "hover:bg-surface-subtle"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                isChecked
                                  ? "border-success bg-success text-success-foreground"
                                  : "border-border-strong bg-background"
                              }`}
                            >
                              {isChecked && (
                                <Check className="h-3 w-3 stroke-[3]" />
                              )}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                                <span
                                  className={`font-sinhala font-medium ${ingredientTextSizeClass} ${
                                    isChecked
                                      ? "text-muted-foreground line-through"
                                      : "text-foreground"
                                  }`}
                                >
                                  {ingredient.name_si}
                                </span>

                                <div className="flex items-center gap-1.5">
                                  {ingredient.display_quantity_si && (
                                    <span className="font-sinhala text-xs font-semibold text-foreground sm:text-[13px]">
                                      {ingredient.display_quantity_si}
                                    </span>
                                  )}
                                  {ingredient.is_estimated && (
                                    <span className="font-sinhala rounded-md bg-warning-subtle px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                      දළ
                                    </span>
                                  )}
                                </div>
                              </div>

                              {ingredient.substitution_note_si && (
                                <p className="font-sinhala mt-0.5 text-xs leading-snug text-muted-foreground">
                                  {ingredient.substitution_note_si}
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="hidden border-t border-border/80 px-6 py-4 lg:flex">
                      <button
                        type="button"
                        onClick={handleNextStage}
                        className="font-sinhala inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover active:scale-[0.99]"
                      >
                        <span>
                          {totalSteps > 0
                            ? "පිසීම අරඹන්න · Start Step 1"
                            : "අවසන් කරන්න · Done"}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </section>
                )}

                {typeof cookStage === "number" && guidedStepObj && (
                  <>
                    <section
                      aria-label={`Step ${cookStage + 1}`}
                      className="card-elevated space-y-4 rounded-2xl p-4 sm:rounded-3xl sm:p-6"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">
                              Step {cookStage + 1} of {totalSteps}
                            </span>
                            {guidedStepObj.stage_label_si && (
                              <h2 className="font-sinhala text-sm font-bold text-foreground sm:text-base">
                                {guidedStepObj.stage_label_si}
                              </h2>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={showEnglishRef}
                              onClick={() => setShowEnglishRef((prev) => !prev)}
                              title="Toggle English subtitle"
                              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                                showEnglishRef
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
                              }`}
                            >
                              <Languages className="h-3 w-3" />
                              <span>EN</span>
                            </button>

                            <button
                              type="button"
                              aria-pressed={largeSinhalaText}
                              onClick={() =>
                                setLargeSinhalaText((prev) => !prev)
                              }
                              title="Toggle larger Sinhala text"
                              className={`font-sinhala inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                                largeSinhalaText
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
                              }`}
                            >
                              <Type className="h-3 w-3" />
                              <span>අ+</span>
                            </button>
                          </div>
                        </div>

                        <StepProvenanceBadges step={guidedStepObj} />
                      </div>

                      <p
                        className={`font-sinhala text-foreground ${stepTextSizeClass}`}
                      >
                        {guidedStepObj.written_si}
                      </p>

                      {showEnglishRef && guidedStepObj.written_en && (
                        <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
                          {guidedStepObj.written_en}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handlePlayTrack(guidedStepObj.step_number)
                          }
                          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                            isPlayingActiveStep
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-surface-elevated text-foreground hover:bg-surface-hover"
                          }`}
                        >
                          {isPlayingActiveStep ? (
                            <>
                              <Pause className="h-3.5 w-3.5 fill-current" />
                              <span className="font-sinhala">නවත්වන්න · Pause</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5" />
                              <span className="font-sinhala">
                                සවන් දෙන්න · Listen
                              </span>
                            </>
                          )}
                        </button>

                        {!guidedStepObj.is_inferred && (
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenStepVideo(
                                guidedStepObj.step_number,
                                guidedStepObj.timestamp_seconds
                              )
                            }
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
                          >
                            <PlayCircle className="h-3.5 w-3.5 text-primary" />
                            <span>
                              Watch at{" "}
                              {formatTimestamp(guidedStepObj.timestamp_seconds)}
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="hidden items-center justify-between gap-3 border-t border-border pt-4 lg:flex">
                        <button
                          type="button"
                          onClick={handlePrevStage}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-border bg-surface-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          <span>{cookStage === 0 ? "Prep" : "Back"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleNextStage}
                          className="font-sinhala inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover active:scale-[0.99]"
                        >
                          <span>
                            {isOnFinalStep
                              ? "අවසන් කරන්න · Finish"
                              : "ඊළඟ පියවර · Next Step"}
                          </span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </section>

                    {/* Desktop-only calm companion blocks below hero step card */}
                    {!isOnFinalStep && displayedSteps[cookStage + 1] && (
                      <button
                        type="button"
                        onClick={() => handleGoToStepIndex(cookStage + 1)}
                        className="hidden w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border/80 bg-surface-card px-4 py-3 text-left transition-colors hover:bg-surface-hover lg:flex"
                      >
                        <div className="min-w-0">
                          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Up next · Step {cookStage + 2}
                          </span>
                          <p className="font-sinhala truncate text-sm font-semibold text-foreground">
                            {displayedSteps[cookStage + 1].stage_label_si ||
                              `Step ${cookStage + 2}`}
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    )}

                    {displayedIngredients.length > 0 && (
                      <section
                        aria-label="Quick ingredients reference"
                        className="hidden rounded-2xl border border-border/80 bg-surface-subtle/60 p-4 lg:block"
                      >
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                          <h3 className="font-sinhala text-xs font-bold text-foreground">
                            අමුද්‍රව්‍ය · Ingredients ({currentServings} දෙනෙකුට)
                          </h3>
                          <span className="text-[11px] font-medium text-muted-foreground">
                            {checkedIngredientIds.length}/
                            {displayedIngredients.length} ready
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          {displayedIngredients.map((ingredient) => {
                            const isChecked = checkedIngredientIds.includes(
                              ingredient.id
                            );
                            return (
                              <button
                                key={ingredient.id}
                                type="button"
                                role="checkbox"
                                aria-checked={isChecked}
                                onClick={() =>
                                  toggleIngredientChecked(ingredient.id)
                                }
                                className={`flex cursor-pointer items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                                  isChecked
                                    ? "border-success/30 bg-success-subtle/20"
                                    : "border-border/60 bg-surface-card hover:bg-surface-hover"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                    isChecked
                                      ? "border-success bg-success text-success-foreground"
                                      : "border-border-strong bg-background"
                                  }`}
                                >
                                  {isChecked && (
                                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                                  )}
                                </span>

                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`font-sinhala truncate text-xs font-medium ${
                                      isChecked
                                        ? "text-muted-foreground line-through"
                                        : "text-foreground"
                                    }`}
                                  >
                                    {ingredient.name_si}
                                  </p>
                                  {(ingredient.display_quantity_si ||
                                    ingredient.is_estimated) && (
                                    <div className="mt-0.5 flex items-center gap-1">
                                      {ingredient.display_quantity_si && (
                                        <span className="font-sinhala text-[11px] font-semibold text-muted-foreground">
                                          {ingredient.display_quantity_si}
                                        </span>
                                      )}
                                      {ingredient.is_estimated && (
                                        <span className="font-sinhala rounded bg-warning-subtle px-1 py-0.5 text-[9px] font-semibold text-warning">
                                          දළ
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </>
                )}

                {cookStage === "done" && (
                  <section className="card-elevated space-y-5 rounded-2xl p-5 text-center sm:rounded-3xl sm:p-8">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-subtle text-success">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-sinhala text-xl font-bold text-foreground sm:text-2xl">
                        Dish Ready · කෑම සූදානම්!
                      </h2>
                      <p className="font-sinhala text-xs text-muted-foreground sm:text-sm">
                        Completed all {totalSteps} steps for {primaryTitle}.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-center">
                      <button
                        type="button"
                        onClick={() => setViewMode("overview")}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-border bg-surface-card px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
                      >
                        <List className="h-4 w-4" />
                        <span>All Steps</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleGoToPrep}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Start Over</span>
                      </button>
                    </div>
                  </section>
                )}
              </>
            ) : (
              <div className="space-y-3.5 sm:space-y-4">
                <section
                  aria-label="All Ingredients"
                  className="card-elevated rounded-2xl p-4 sm:rounded-3xl sm:p-6"
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="font-sinhala text-sm font-bold text-foreground sm:text-base">
                      Ingredients · අමුද්‍රව්‍ය ({currentServings} දෙනෙකුට)
                    </h2>
                    <button
                      type="button"
                      onClick={() => handlePlayTrack("ingredients")}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-3 text-xs font-medium transition-colors ${
                        isPlayingIngredients
                          ? "bg-primary text-primary-foreground"
                          : "bg-surface-elevated text-foreground hover:bg-surface-hover"
                      }`}
                    >
                      {isPlayingIngredients ? (
                        <>
                          <Pause className="h-3.5 w-3.5 fill-current" />
                          <span className="font-sinhala">නවත්වන්න</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span className="font-sinhala">අසන්න</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {displayedIngredients.map((ingredient) => (
                      <div
                        key={ingredient.id}
                        title={ingredient.substitution_note_si ?? undefined}
                        className={`font-sinhala inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-surface px-2.5 py-1.5 text-foreground ${ingredientTextSizeClass}`}
                      >
                        <span className="font-medium">{ingredient.name_si}</span>
                        {ingredient.display_quantity_si && (
                          <span className="text-muted-foreground">
                            · {ingredient.display_quantity_si}
                          </span>
                        )}
                        {ingredient.is_estimated && (
                          <span className="rounded-md bg-warning-subtle px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                            දළ
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                <section aria-label="All Steps" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h2 className="font-sinhala text-sm font-bold text-foreground sm:text-base">
                      Steps · පියවර ({displayedSteps.length})
                    </h2>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={showEnglishRef}
                        onClick={() => setShowEnglishRef((prev) => !prev)}
                        className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                          showEnglishRef
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
                        }`}
                      >
                        <Languages className="h-3 w-3" />
                        <span>EN</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={largeSinhalaText}
                        onClick={() => setLargeSinhalaText((prev) => !prev)}
                        className={`font-sinhala inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                          largeSinhalaText
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
                        }`}
                      >
                        <Type className="h-3 w-3" />
                        <span>අ+</span>
                      </button>
                    </div>
                  </div>

                  <ol className="space-y-2.5">
                    {displayedSteps.map((step, index) => {
                      const isSelected = selectedTrack === step.step_number;
                      const isStepPlaying = isSelected && isMainPlaying;
                      return (
                        <li
                          key={step.step_number}
                          className={`card-elevated rounded-2xl p-4 transition-all sm:p-5 ${
                            isSelected
                              ? "border-primary/45 ring-1 ring-primary/15"
                              : ""
                          }`}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleGoToStepIndex(index)}
                              className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
                            >
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
                                {index + 1}
                              </span>
                              <span className="font-sinhala truncate text-sm font-bold text-foreground sm:text-base">
                                {step.stage_label_si ||
                                  `පියවර ${step.step_number}`}
                              </span>
                            </button>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handlePlayTrack(step.step_number)
                                }
                                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
                                  isStepPlaying
                                    ? "bg-primary text-primary-foreground"
                                    : "border border-border bg-surface-elevated text-foreground hover:bg-surface-hover"
                                }`}
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                <span className="font-sinhala">
                                  {isStepPlaying ? "නවත්වන්න" : "සවන් දෙන්න"}
                                </span>
                              </button>

                              {!step.is_inferred && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStepSeekVideo(
                                      step.step_number,
                                      step.timestamp_seconds
                                    )
                                  }
                                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 font-mono text-xs font-semibold text-foreground hover:bg-surface-hover"
                                >
                                  <PlayCircle className="h-3.5 w-3.5 text-primary" />
                                  <span>
                                    {formatTimestamp(step.timestamp_seconds)}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="mb-2">
                            <StepProvenanceBadges step={step} />
                          </div>

                          <p
                            className={`font-sinhala text-foreground ${stepTextSizeClass}`}
                          >
                            {step.written_si}
                          </p>

                          {showEnglishRef && step.written_en && (
                            <p className="mt-2 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
                              {step.written_en}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </section>
              </div>
            )}

            {/* Lightweight mobile recipe customization row */}
            <section
              aria-label="Mobile quick recipe adjustments"
              className="space-y-2.5 rounded-2xl border border-border/80 bg-surface-card p-3.5 lg:hidden"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-success" />
                  <span className="font-sinhala text-xs font-semibold text-muted-foreground">
                    Adjust with AI · වෙනස් කරන්න
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAiChatOpen(true)}
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-success px-3.5 text-xs font-semibold text-success-foreground shadow-xs transition-opacity hover:opacity-95"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>Ask AI</span>
                  {activeChangeCount > 0 && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-background text-[10px] font-bold text-success">
                      {activeChangeCount}
                    </span>
                  )}
                </button>
              </div>

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_ADJUST_BUTTONS.map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handleQuickAdjust(btn.prompt)}
                    className="font-sinhala inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-border bg-surface-card px-3 text-xs font-medium text-foreground transition-all hover:border-border-strong hover:bg-surface-hover active:scale-95"
                  >
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>

      {viewMode === "guided" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 px-3 py-2.5 backdrop-blur-md pb-[max(0.65rem,env(safe-area-inset-bottom))] lg:hidden">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            {cookStage !== "prep" && (
              <button
                type="button"
                onClick={handlePrevStage}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-2xl border border-border bg-surface-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{cookStage === 0 ? "Prep" : "Back"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAiChatOpen(true)}
              aria-label="Ask Muluthangeya AI or modify recipe"
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-success px-3.5 text-xs font-semibold text-success-foreground shadow-xs transition-all hover:opacity-95 active:scale-[0.98]"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>Ask AI</span>
              {activeChangeCount > 0 && (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-background text-[10px] font-bold text-success">
                  {activeChangeCount}
                </span>
              )}
            </button>

            {cookStage === "done" ? (
              <button
                type="button"
                onClick={handleGoToPrep}
                className="inline-flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span className="truncate">Start Over</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNextStage}
                className="inline-flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover active:scale-[0.99]"
              >
                <span className="truncate">
                  {cookStage === "prep"
                    ? totalSteps > 0
                      ? "Start Step 1"
                      : "Done"
                    : isOnFinalStep
                      ? "Finish"
                      : "Next Step"}
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            )}
          </div>
        </div>
      )}

      <KitchenAiChatSheet
        chat={chat}
        isOpen={isAiChatOpen}
        activePlayerId={activePlayerId}
        activeChangeCount={activeChangeCount}
        isResetting={isResetting}
        hideFloatingTriggerOnMobile={viewMode === "guided"}
        onOpenChange={setIsAiChatOpen}
        onActivatePlayer={handleActivatePlayer}
        onSeekVideo={handleSeekVideoOnly}
      />
    </div>
  );
}
