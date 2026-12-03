"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Languages,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Share2,
  Sparkles,
  Volume2,
} from "lucide-react";
import { MuluthangeyaLogo } from "@/components/brand/MuluthangeyaLogo";
import { SinhalaAudioPlayer } from "@/components/media/SinhalaAudioPlayer";
import { YouTubePlayer } from "@/components/media/YouTubePlayer";
import { useChefGuide } from "@/features/chef/hooks/useChefGuide";
import { useKitchenAiChat } from "@/features/chef/hooks/useKitchenAiChat";
import { buildRecipePagePath, buildWhatsAppShareUrl } from "@/lib/share";
import { formatTimestamp } from "@/lib/youtube";
import { KitchenAiChatSheet } from "./KitchenAiChatSheet";

interface ChefGuideViewProps {
  recipeId: string;
  shareToken: string;
}

const subscribeNoop = () => () => {};

export function ChefGuideView({ recipeId, shareToken }: ChefGuideViewProps) {
  const {
    recipe,
    channelName,
    homeownerNote,
    displayedIngredients,
    displayedSteps,
    currentServings,
    appliedChanges,
    isModified,
    isResetting,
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
    currentStepForAsk,
    activeAudioUrl,
    activeAudioTitle,
    activeAudioSubtitle,
    hasPrevTrack,
    hasNextTrack,
    setIsMainPlaying,
    setLargeSinhalaText,
    setShowEnglishRef,
    setIsAiChatOpen,
    handleActivatePlayer,
    handleScaleServings,
    handleUpdateRecipe,
    handleApplyRestoredRecipe,
    handleResetChanges,
    handleSeekVideoOnly,
    handleStepSeekVideo,
    handleVideoPlayStart,
    handleVideoTimeUpdate,
    handleSelectStep,
    handlePlayTrack,
    handlePrevTrack,
    handleNextTrack,
    handleRestartAudio,
    handleTrackEnded,
  } = useChefGuide(recipeId, shareToken);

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
  const shareOrigin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => ""
  );
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef("");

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

    // Append a non-breaking space on identical consecutive announcements so VoiceOver re-announces.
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
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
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
  const firstOriginalStep = recipe.steps.reduce(
    (lowest, step) =>
      lowest === null || step.step_number < lowest.step_number ? step : lowest,
    null as (typeof recipe.steps)[number] | null
  );
  const initialVideoStartSeconds = firstOriginalStep?.timestamp_seconds ?? 0;
  const hasAppliedChanges = appliedChanges.length > 0;
  const isPlayingIngredients =
    selectedTrack === "ingredients" && isMainPlaying;

  return (
    <div
      lang="si"
      className="studio-backdrop min-h-dvh bg-background pb-24 text-foreground"
    >
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Muluthangeya"
              className="inline-flex items-center"
            >
              <MuluthangeyaLogo className="h-11 w-auto sm:h-12" />
            </Link>

            <span
              aria-hidden="true"
              className="hidden h-5 w-px bg-border-strong sm:block"
            />

            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 text-xs font-medium text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Video</span>
            </Link>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Share on WhatsApp"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface-card px-3 text-xs font-medium text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:bg-surface-hover"
            >
              <Share2 className="h-3.5 w-3.5 text-success" />
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success-accent" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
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

      <main className="animate-fade-slide-up mx-auto max-w-7xl px-4 pt-2 sm:px-6 sm:pt-4">
        <div className="mb-4 space-y-1.5 sm:mb-5">
          <h1 className="text-xl font-bold leading-snug text-foreground sm:text-2xl">
            {recipe.title_en || recipe.title_si}
          </h1>
          <p className="font-sinhala text-xs text-muted-foreground">
            {[recipe.title_en ? recipe.title_si : null, recipe.cooking_method]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {recipe.summary_si && (
            <p className="font-sinhala max-w-4xl pt-0.5 text-sm leading-relaxed text-muted-foreground">
              {recipe.summary_si}
            </p>
          )}

          {homeownerNote && (
            <p className="font-sinhala mt-2 max-w-4xl rounded-xl bg-accent-warm px-3.5 py-2 text-xs leading-relaxed text-accent-warm-foreground">
              <span className="font-semibold">සටහන · Note: </span>
              {homeownerNote}
            </p>
          )}

          {(hasAppliedChanges || isModified) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
                  {isResetting ? "පත් කරමින්..." : "මුල් වට්ටෝරුවට · Original"}
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-7 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-8">
          <div className="space-y-3.5 lg:sticky lg:top-20">
            <section aria-label="Original YouTube Video">
              <YouTubePlayer
                videoId={recipe.youtube_video_id}
                title={recipe.title_en}
                initialStartSeconds={initialVideoStartSeconds}
                startSeconds={videoStartSeconds}
                playTrigger={videoPlayTrigger}
                onPlayStart={handleVideoPlayStart}
                onTimeUpdate={handleVideoTimeUpdate}
              />
            </section>

            <section
              aria-label="YouTube Channel"
              className="card-elevated flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
                  Channel · මූලික නාලිකාව
                </span>
                <p className="truncate text-sm font-semibold text-foreground">
                  {channelName}
                </p>
              </div>
              <a
                href={recipe.youtube_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                <span>YouTube</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </section>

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

            <section aria-label="Ingredients" className="pt-1">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="font-sinhala text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  අමුද්‍රව්‍ය · Ingredients ({currentServings} දෙනෙකුට)
                </h2>
                <button
                  type="button"
                  onClick={() => handlePlayTrack("ingredients")}
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                    isPlayingIngredients
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-elevated text-foreground hover:bg-surface-hover"
                  }`}
                >
                  {isPlayingIngredients ? (
                    <>
                      <Pause className="h-3 w-3 fill-current" />
                      <span className="font-sinhala">නවත්වන්න</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 fill-current" />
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
                    className="font-sinhala inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-border/90 bg-surface-card px-2.5 py-1.5 text-xs leading-snug text-foreground shadow-[0_1px_2px_rgba(24,24,27,0.03)]"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-success/70"
                    />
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
          </div>

          <div className="space-y-4">
            <section
              aria-label="Ask AI quick adjustments"
              className="rounded-2xl border border-success/20 bg-gradient-to-br from-surface-card to-success-subtle/35 p-3 shadow-[0_1px_2px_rgba(24,24,27,0.03)]"
            >
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-success" />
                <span className="font-sinhala text-xs font-semibold text-foreground">
                  Ask AI · ඉක්මන් වෙනස්කම්
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  title="Ask AI to make this recipe mild"
                  onClick={() =>
                    handleQuickAdjust(
                      "මිරිස් සහ සැර අඩු කරන්න (Make it mild)"
                    )
                  }
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-card px-3 text-xs font-medium text-foreground ring-1 ring-border-strong transition-all hover:bg-surface-hover active:scale-95"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-success" />
                  <span>මිරිස් අඩු · Mild</span>
                </button>
                <button
                  type="button"
                  title="Ask AI to double the servings"
                  onClick={() =>
                    handleQuickAdjust(
                      "අමුද්‍රව්‍ය ප්‍රමාණය දෙගුණ කරන්න (Double recipe portions)"
                    )
                  }
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-card px-3 text-xs font-medium text-foreground ring-1 ring-border-strong transition-all hover:bg-surface-hover active:scale-95"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-success" />
                  <span>ප්‍රමාණය ×2</span>
                </button>
                <button
                  type="button"
                  title="Ask AI to simplify the Sinhala steps"
                  onClick={() =>
                    handleQuickAdjust("පියවර සරල කරන්න (Simplify steps)")
                  }
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-card px-3 text-xs font-medium text-foreground ring-1 ring-border-strong transition-all hover:bg-surface-hover active:scale-95"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-success" />
                  <span>සරල · Short</span>
                </button>
                <button
                  type="button"
                  title="Ask AI for local Sri Lankan ingredient substitutes"
                  onClick={() =>
                    handleQuickAdjust(
                      "මෙහි අමුද්‍රව්‍ය වෙනුවට ගත හැකි ලංකාවේ ආදේශක මොනවාද?"
                    )
                  }
                  className="font-sinhala inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-card px-3 text-xs font-medium text-foreground ring-1 ring-border-strong transition-all hover:bg-surface-hover active:scale-95"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-success" />
                  <span>ආදේශක? · Swaps</span>
                </button>
              </div>
            </section>

            <section aria-label="Sinhala Transcription">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="font-sinhala text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  වීඩියෝවේ සිංහල පියවර · Steps ({displayedSteps.length})
                </h2>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={largeSinhalaText}
                    onClick={() => setLargeSinhalaText((value) => !value)}
                    title="Toggle larger Sinhala font"
                    className={`font-sinhala h-7 cursor-pointer rounded-lg px-2 text-xs font-semibold transition-colors ${
                      largeSinhalaText
                        ? "bg-primary text-primary-foreground"
                        : "bg-surface-elevated text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    අ+
                  </button>
                  <button
                    type="button"
                    aria-pressed={showEnglishRef}
                    onClick={() => setShowEnglishRef((value) => !value)}
                    title="Toggle English translation"
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                      showEnglishRef
                        ? "bg-primary text-primary-foreground"
                        : "bg-surface-elevated text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>EN</span>
                  </button>
                </div>
              </div>

              <ol className="space-y-1.5">
                {displayedSteps.map((step, index) => {
                  const isSelected = selectedTrack === step.step_number;
                  const isStepPlaying = isSelected && isMainPlaying;

                  return (
                    <li
                      key={step.step_number}
                      className={`rounded-xl border px-3 py-2.5 transition-all duration-150 ${
                        isSelected
                          ? "border-primary/40 bg-surface-card shadow-sm ring-1 ring-primary/15"
                          : "border-border bg-surface-card shadow-[0_1px_2px_rgba(24,24,27,0.03)] hover:border-border-strong"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSelectStep(step.step_number)}
                          className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
                        >
                          <span
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                              isSelected
                                ? "bg-primary text-primary-foreground"
                                : "bg-surface-hover text-foreground"
                            }`}
                          >
                            {index + 1}
                          </span>
                          <span className="font-sinhala truncate text-xs font-semibold text-muted-foreground">
                            {step.stage_label_si || `පියවර ${step.step_number}`}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePlayTrack(step.step_number)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              isStepPlaying
                                ? "bg-primary text-primary-foreground"
                                : "bg-surface-elevated text-foreground hover:bg-surface-hover"
                            }`}
                          >
                            <Volume2 className="h-3 w-3" />
                            <span className="font-sinhala">
                              {isStepPlaying ? "නවත්වන්න" : "සවන් දෙන්න"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleStepSeekVideo(
                                step.step_number,
                                step.timestamp_seconds
                              )
                            }
                            title="Jump YouTube video to this timestamp"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <PlayCircle className="h-3 w-3" />
                            <span>
                              {formatTimestamp(step.timestamp_seconds)}
                            </span>
                          </button>
                        </div>
                      </div>

                      <p
                        className={`font-sinhala leading-[1.68] text-foreground ${
                          largeSinhalaText
                            ? "text-[16.5px] font-medium sm:text-[17.5px]"
                            : "text-[13.5px] sm:text-[14px]"
                        }`}
                      >
                        {step.written_si}
                      </p>

                      {showEnglishRef && (
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {step.written_en ||
                            "English reference not available for this step yet."}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
        </div>
      </main>

      <KitchenAiChatSheet
        chat={chat}
        isOpen={isAiChatOpen}
        activePlayerId={activePlayerId}
        activeChangeCount={
          appliedChanges.length > 0 ? appliedChanges.length : isModified ? 1 : 0
        }
        isResetting={isResetting}
        onOpenChange={setIsAiChatOpen}
        onActivatePlayer={handleActivatePlayer}
        onSeekVideo={handleSeekVideoOnly}
      />
    </div>
  );
}
