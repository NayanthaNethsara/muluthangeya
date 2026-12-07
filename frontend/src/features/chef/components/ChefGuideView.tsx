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
  ExternalLink,
  Languages,
  List,
  MoreHorizontal,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Share2,
  Sparkles,
  Volume2,
  X,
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
    handleCloseVideo,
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

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyStatusText, setCopyStatusText] = useState("");
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuOpen]);

  async function handleCopyShareLink() {
    const sharePath = buildRecipePagePath(
      recipe?.id || recipeId,
      activeShareToken
    );
    const origin =
      shareOrigin ||
      (typeof window !== "undefined" ? window.location.origin : "");
    const urlToCopy = origin ? `${origin}${sharePath}` : sharePath;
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

  const sharePath = buildRecipePagePath(recipe.id, activeShareToken);
  const resolvedShareUrl = shareOrigin
    ? `${shareOrigin}${sharePath}`
    : sharePath;
  const whatsappUrl = buildWhatsAppShareUrl(recipe.title_si, resolvedShareUrl);
  const totalSteps = displayedSteps.length;
  const hasAppliedChanges = appliedChanges.length > 0;
  const isPlayingIngredients =
    selectedTrack === "ingredients" && isMainPlaying;

  const progressMax = Math.max(1, totalSteps + 1);
  const progressValue =
    cookStage === "prep"
      ? 1
      : typeof cookStage === "number"
        ? Math.min(progressMax, cookStage + 2)
        : progressMax;

  const stageLabel =
    cookStage === "prep"
      ? "සූදානම · Prep Ingredients"
      : typeof cookStage === "number"
        ? `පියවර ${cookStage + 1} / ${totalSteps}`
        : "සූදානම් · Done";

  const isOnFinalStep =
    typeof cookStage === "number" && cookStage >= totalSteps - 1;

  const stepTextSizeClass = largeSinhalaText
    ? "text-[21px] sm:text-[23px] font-medium leading-[1.75]"
    : "text-[17.5px] sm:text-[19px] leading-[1.72]";

  return (
    <div
      lang="si"
      className="studio-backdrop min-h-dvh bg-background pb-28 text-foreground"
    >
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              aria-label="Muluthangeya"
              className="inline-flex shrink-0 items-center"
            >
              <MuluthangeyaLogo className="h-9 w-auto sm:h-10" />
            </Link>
            <span className="font-sinhala truncate text-xs font-semibold text-muted-foreground sm:text-sm">
              {recipe.title_si}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-pressed={showEnglishRef}
              onClick={() => setShowEnglishRef((value) => !value)}
              title="Toggle English step subtitle"
              className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                showEnglishRef
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface-card text-foreground hover:bg-surface-hover"
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span>EN</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setViewMode((prev) =>
                  prev === "guided" ? "overview" : "guided"
                )
              }
              className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-card px-2.5 text-xs font-medium text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover"
            >
              <List className="h-3.5 w-3.5" />
              <span>
                {viewMode === "guided"
                  ? "සියලු පියවර · All"
                  : "පියවරෙන් · Cook"}
              </span>
            </button>

            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                aria-label="More options"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-card text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {isMenuOpen && (
                <div
                  role="menu"
                  className="card-elevated absolute right-0 mt-2 w-56 rounded-2xl p-1.5 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={largeSinhalaText}
                    onClick={() => {
                      setLargeSinhalaText((prev) => !prev);
                      setIsMenuOpen(false);
                    }}
                    className="font-sinhala flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    <span>විශාල අකුරු · Larger text</span>
                    <span className="font-semibold text-primary">
                      {largeSinhalaText ? "On" : "අ+"}
                    </span>
                  </button>

                  <a
                    role="menuitem"
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    <Share2 className="h-3.5 w-3.5 text-success" />
                    <span>Share on WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleCopyShareLink()}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success" />
                        <span>Copied link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>

                  <a
                    role="menuitem"
                    href={recipe.youtube_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Open on YouTube</span>
                  </a>

                  <div className="my-1 h-px bg-border" />

                  <Link
                    role="menuitem"
                    href="/"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>New Video (Studio)</span>
                  </Link>
                </div>
              )}
              <span role="status" className="visually-hidden">
                {copyStatusText}
              </span>
            </div>
          </div>
        </div>

        {viewMode === "guided" && (
          <div className="mx-auto max-w-2xl px-3 pt-1 pb-2.5 sm:px-6">
            <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold">
              <span className="font-sinhala text-foreground">{stageLabel}</span>
              {wakeLock.isActive && (
                <span className="font-sinhala text-[10px] font-medium text-success">
                  තිරය දැල්වේ · Screen awake
                </span>
              )}
            </div>
            <progress
              className="cook-progress"
              max={progressMax}
              value={progressValue}
              aria-label="Cooking progress"
            />
          </div>
        )}
      </header>

      <main className="animate-fade-slide-up mx-auto max-w-4xl px-3 pt-4 sm:px-6 sm:pt-6">
        {viewMode === "guided" ? (
          <div className="mx-auto max-w-2xl space-y-4">
            {cookStage === "prep" && (
              <>
                <section className="card-elevated rounded-3xl p-5 sm:p-6">
                  <h1 className="font-sinhala text-xl font-bold leading-snug text-foreground sm:text-2xl">
                    {recipe.title_si}
                  </h1>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                    {[recipe.title_en, recipe.cooking_method]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {recipe.summary_si && (
                    <p className="font-sinhala mt-2.5 text-sm leading-relaxed text-muted-foreground">
                      {recipe.summary_si}
                    </p>
                  )}

                  {homeownerNote && (
                    <p className="font-sinhala mt-3 rounded-xl bg-accent-warm px-3.5 py-2 text-xs leading-relaxed text-accent-warm-foreground">
                      <span className="font-semibold">සටහන · Note: </span>
                      {homeownerNote}
                    </p>
                  )}

                  {(hasAppliedChanges || isModified) && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
                          {isResetting
                            ? "පත් කරමින්..."
                            : "මුල් වට්ටෝරුවට · Original"}
                        </span>
                      </button>
                    </div>
                  )}
                </section>

                <section aria-label="Ingredients Audio">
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

                <section aria-label="Ingredient Checklist" className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="font-sinhala text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      අමුද්‍රව්‍ය සූදානම් කරගන්න · Ingredients (
                      {currentServings} දෙනෙකුට)
                    </h2>
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                      {checkedIngredientIds.length}/{displayedIngredients.length}
                    </span>
                  </div>

                  <div className="space-y-2">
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
                          onClick={() => toggleIngredientChecked(ingredient.id)}
                          className={`flex min-h-[54px] w-full cursor-pointer items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all ${
                            isChecked
                              ? "border-success/40 bg-success-subtle/35"
                              : "border-border bg-surface-card shadow-[0_1px_2px_rgba(24,24,27,0.03)] hover:border-border-strong"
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
                            {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`font-sinhala text-sm font-semibold ${
                                  isChecked
                                    ? "text-muted-foreground line-through"
                                    : "text-foreground"
                                }`}
                              >
                                {ingredient.name_si}
                              </span>

                              <div className="flex items-center gap-1.5">
                                {ingredient.display_quantity_si && (
                                  <span className="font-sinhala text-sm font-medium text-foreground">
                                    {ingredient.display_quantity_si}
                                  </span>
                                )}
                                {ingredient.is_estimated && (
                                  <span className="font-sinhala rounded-md bg-warning-subtle px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                    දළ · Approx
                                  </span>
                                )}
                              </div>
                            </div>

                            {ingredient.substitution_note_si && (
                              <p className="font-sinhala mt-1 text-xs leading-snug text-muted-foreground">
                                {ingredient.substitution_note_si}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}

            {typeof cookStage === "number" && guidedStepObj && (
              <section
                aria-label={`Step ${cookStage + 1}`}
                className="card-elevated space-y-5 rounded-3xl p-5 sm:p-7"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sinhala inline-flex items-center rounded-full bg-primary px-3 py-1 text-xs font-bold text-primary-foreground">
                      පියවර {cookStage + 1} / {totalSteps}
                    </span>
                    {guidedStepObj.stage_label_si && (
                      <h1 className="font-sinhala text-base font-bold text-foreground sm:text-lg">
                        {guidedStepObj.stage_label_si}
                      </h1>
                    )}
                  </div>

                  <StepProvenanceBadges step={guidedStepObj} />
                </div>

                <p className={`font-sinhala text-foreground ${stepTextSizeClass}`}>
                  {guidedStepObj.written_si}
                </p>

                {showEnglishRef && guidedStepObj.written_en && (
                  <p className="border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">
                    {guidedStepObj.written_en}
                  </p>
                )}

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

                {!guidedStepObj.is_inferred && (
                  <div className="pt-0.5">
                    {isVideoExpanded ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-medium text-muted-foreground">
                            Clip at {formatTimestamp(guidedStepObj.timestamp_seconds)}
                          </span>
                          <button
                            type="button"
                            onClick={handleCloseVideo}
                            className="font-sinhala inline-flex cursor-pointer items-center gap-1 rounded-xl bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>වීඩියෝව වසන්න · Hide video</span>
                          </button>
                        </div>
                        <YouTubePlayer
                          videoId={recipe.youtube_video_id}
                          title={recipe.title_en}
                          initialStartSeconds={guidedStepObj.timestamp_seconds}
                          startSeconds={videoStartSeconds}
                          playTrigger={videoPlayTrigger}
                          onPlayStart={handleVideoPlayStart}
                          onTimeUpdate={handleVideoTimeUpdate}
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenStepVideo(
                            guidedStepObj.step_number,
                            guidedStepObj.timestamp_seconds
                          )
                        }
                        className="font-sinhala inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-border bg-background/70 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
                      >
                        <PlayCircle className="h-4 w-4 text-primary" />
                        <span>
                          වීඩියෝව බලන්න · Watch clip (
                          {formatTimestamp(guidedStepObj.timestamp_seconds)})
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

            {cookStage === "done" && (
              <section className="card-elevated space-y-5 rounded-3xl p-6 text-center sm:p-8">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-subtle text-success">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-sinhala text-2xl font-bold text-foreground">
                    කෑම සූදානම්! · Dish Ready
                  </h1>
                  <p className="font-sinhala text-sm text-muted-foreground">
                    {recipe.title_si} පියවර {totalSteps} සාර්ථකව අවසන් කළා.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-center">
                  <button
                    type="button"
                    onClick={() => setViewMode("overview")}
                    className="font-sinhala inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-border bg-surface-card px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
                  >
                    <List className="h-4 w-4" />
                    <span>සියලු පියවර බලන්න · All Steps</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAiChatOpen(true)}
                    className="font-sinhala inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
                  >
                    <Sparkles className="h-4 w-4 text-success-accent" />
                    <span>Ask AI · වෙනස් කරන්න</span>
                  </button>
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="space-y-1.5">
              <h1 className="font-sinhala text-xl font-bold text-foreground sm:text-2xl">
                {recipe.title_si}
              </h1>
              <p className="text-xs text-muted-foreground">
                {[recipe.title_en, recipe.cooking_method]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {recipe.summary_si && (
                <p className="font-sinhala text-sm leading-relaxed text-muted-foreground">
                  {recipe.summary_si}
                </p>
              )}
              {homeownerNote && (
                <p className="font-sinhala mt-2 rounded-xl bg-accent-warm px-3.5 py-2 text-xs text-accent-warm-foreground">
                  <span className="font-semibold">සටහන · Note: </span>
                  {homeownerNote}
                </p>
              )}
            </div>

            {isVideoExpanded && (
              <section aria-label="YouTube Clip" className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-muted-foreground">
                    Video preview
                  </span>
                  <button
                    type="button"
                    onClick={handleCloseVideo}
                    className="font-sinhala inline-flex cursor-pointer items-center gap-1 rounded-xl bg-surface-elevated px-3 py-1 text-xs font-medium text-foreground hover:bg-surface-hover"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>වසන්න · Hide video</span>
                  </button>
                </div>
                <YouTubePlayer
                  videoId={recipe.youtube_video_id}
                  title={recipe.title_en}
                  initialStartSeconds={videoStartSeconds}
                  startSeconds={videoStartSeconds}
                  playTrigger={videoPlayTrigger}
                  onPlayStart={handleVideoPlayStart}
                  onTimeUpdate={handleVideoTimeUpdate}
                />
              </section>
            )}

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

            <section aria-label="All Ingredients" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-sinhala text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  අමුද්‍රව්‍ය · Ingredients ({currentServings} දෙනෙකුට)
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
                    className="font-sinhala inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface-card px-2.5 py-1.5 text-xs text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)]"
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

            <section aria-label="All Steps" className="space-y-2">
              <h2 className="font-sinhala text-xs font-bold uppercase tracking-wide text-muted-foreground">
                සියලු පියවර · Steps ({displayedSteps.length})
              </h2>
              <ol className="space-y-2">
                {displayedSteps.map((step, index) => {
                  const isSelected = selectedTrack === step.step_number;
                  const isStepPlaying = isSelected && isMainPlaying;
                  return (
                    <li
                      key={step.step_number}
                      className={`card-elevated rounded-2xl p-4 transition-all ${
                        isSelected ? "border-primary/45 ring-1 ring-primary/15" : ""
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
                          <span className="font-sinhala truncate text-sm font-semibold text-foreground">
                            {step.stage_label_si || `පියවර ${step.step_number}`}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePlayTrack(step.step_number)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition-colors ${
                              isStepPlaying
                                ? "bg-primary text-primary-foreground"
                                : "bg-surface-elevated text-foreground hover:bg-surface-hover"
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
                              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-surface-elevated px-2.5 py-1 font-mono text-xs text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                            >
                              <PlayCircle className="h-3.5 w-3.5" />
                              <span>{formatTimestamp(step.timestamp_seconds)}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mb-2">
                        <StepProvenanceBadges step={step} />
                      </div>

                      <p
                        className={`font-sinhala leading-[1.7] text-foreground ${
                          largeSinhalaText
                            ? "text-[17px] font-medium"
                            : "text-[14.5px]"
                        }`}
                      >
                        {step.written_si}
                      </p>

                      {showEnglishRef && step.written_en && (
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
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
      </main>

      {viewMode === "guided" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 px-3 py-2.5 backdrop-blur-md pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:px-6">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            {cookStage !== "prep" && (
              <button
                type="button"
                onClick={handlePrevStage}
                className="font-sinhala inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-border bg-surface-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>පසුපසට · Back</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAiChatOpen(true)}
              aria-label="Ask Muluthangeya AI or modify recipe"
              className="font-sinhala inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-border bg-surface-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-success" />
              <span>Ask AI</span>
              {(appliedChanges.length > 0 || isModified) && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-success text-[10px] font-bold text-success-foreground">
                  {appliedChanges.length > 0 ? appliedChanges.length : 1}
                </span>
              )}
            </button>

            {cookStage === "done" ? (
              <button
                type="button"
                onClick={handleGoToPrep}
                className="font-sinhala inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
              >
                <RotateCcw className="h-4 w-4" />
                <span>මුල සිට බලන්න · Start Over</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNextStage}
                className="font-sinhala inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover active:scale-[0.99]"
              >
                <span>
                  {cookStage === "prep"
                    ? totalSteps > 0
                      ? "පිසීම අරඹන්න · Start Step 1"
                      : "අවසන් කරන්න · Done"
                    : isOnFinalStep
                      ? "අවසන් කරන්න · Finish"
                      : "ඊළඟ පියවර · Next Step"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      <KitchenAiChatSheet
        chat={chat}
        isOpen={isAiChatOpen}
        activePlayerId={activePlayerId}
        activeChangeCount={
          appliedChanges.length > 0 ? appliedChanges.length : isModified ? 1 : 0
        }
        isResetting={isResetting}
        hideFloatingTrigger={viewMode === "guided"}
        onOpenChange={setIsAiChatOpen}
        onActivatePlayer={handleActivatePlayer}
        onSeekVideo={handleSeekVideoOnly}
      />
    </div>
  );
}
