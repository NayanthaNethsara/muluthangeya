"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AudioPlayer } from "@/components/AudioPlayer";
import {
  AlertIcon,
  ArrowLeftIcon,
  PauseIcon,
  PlayIcon,
  VideoIcon,
} from "@/components/Icons";
import { StepCard } from "@/components/StepCard";
import { VoiceAskBar } from "@/components/VoiceAskBar";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { LocalizedIngredient, RecipeResponse, fetchRecipe } from "@/lib/api";

type PanelTab = "ingredients" | "steps";

export default function ChefRecipePage() {
  const params = useParams<{ id: string }>();
  const recipeId = params?.id ?? "";

  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [displayedIngredients, setDisplayedIngredients] = useState<
    LocalizedIngredient[]
  >([]);
  const [currentServings, setCurrentServings] = useState<number>(4);
  const [selectedTrack, setSelectedTrack] = useState<"ingredients" | number>(
    "ingredients"
  );
  const [playTrigger, setPlayTrigger] = useState(0);
  const [isMainPlaying, setIsMainPlaying] = useState(false);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PanelTab>("ingredients");
  const [videoStartSeconds, setVideoStartSeconds] = useState(0);
  const [videoPlayTrigger, setVideoPlayTrigger] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!recipeId) {
      return;
    }
    let isCancelled = false;

    async function load() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const loaded = await fetchRecipe(recipeId);
        if (isCancelled) {
          return;
        }
        setRecipe(loaded);
        setDisplayedIngredients(loaded.ingredients);
        setCurrentServings(loaded.base_servings);
        setSelectedTrack("ingredients");
        setActiveTab("ingredients");
      } catch (error) {
        if (!isCancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "වට්ටෝරුව ලබාගැනීමට නොහැකි විය."
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();
    return () => {
      isCancelled = true;
    };
  }, [recipeId]);

  const handleActivatePlayer = useCallback((playerId: string) => {
    setActivePlayerId(playerId);
  }, []);

  const handleScaleServings = useCallback(
    (targetServings: number, ingredients: LocalizedIngredient[]) => {
      setCurrentServings(targetServings);
      setDisplayedIngredients(ingredients);
      setActiveTab("ingredients");
    },
    []
  );

  const handleSeekVideoOnly = useCallback((timestampSeconds: number) => {
    setVideoStartSeconds(timestampSeconds);
    setVideoPlayTrigger((value) => value + 1);
  }, []);

  const handleStepSeekVideo = useCallback(
    (stepNumber: number, timestampSeconds: number) => {
      setSelectedTrack(stepNumber);
      setActiveTab("steps");
      setVideoStartSeconds(timestampSeconds);
      setVideoPlayTrigger((value) => value + 1);
    },
    []
  );

  const handleVideoPlayStart = useCallback(() => {
    setActivePlayerId("youtube-video");
  }, []);

  function handleResetServings() {
    if (!recipe) {
      return;
    }
    setCurrentServings(recipe.base_servings);
    setDisplayedIngredients(recipe.ingredients);
  }

  function handleSelectStep(stepNumber: number) {
    setSelectedTrack(stepNumber);
    setActiveTab("steps");
  }

  function handlePlayTrack(track: "ingredients" | number) {
    setActiveTab(track === "ingredients" ? "ingredients" : "steps");
    if (
      selectedTrack === track &&
      isMainPlaying &&
      activePlayerId === "main-stage"
    ) {
      setActivePlayerId("pause-request");
      return;
    }
    setSelectedTrack(track);
    setPlayTrigger((value) => value + 1);
  }

  if (isLoading) {
    return (
      <main
        lang="si"
        className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center px-4 py-12"
      >
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border bg-surface p-8 text-center"
        >
          <p className="text-lg font-normal text-foreground">
            වට්ටෝරුව සකසමින් පවතී...
          </p>
        </div>
      </main>
    );
  }

  if (errorMessage || !recipe) {
    return (
      <main
        lang="si"
        className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-4 px-4 py-12"
      >
        <div
          role="alert"
          className="flex flex-col gap-4 rounded-xl border border-destructive/30 bg-destructive-subtle p-6 text-destructive"
        >
          <div className="flex items-center gap-2.5">
            <AlertIcon className="h-5 w-5 shrink-0" />
            <h1 className="text-xl font-medium">වට්ටෝරුව හමු නොවීය</h1>
          </div>
          <p className="text-base">
            {errorMessage || "මෙම වට්ටෝරුව සොයාගැනීමට නොහැකි විය."}
          </p>
          <Link
            href="/"
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-border bg-surface-card px-4 py-2 text-sm font-medium text-foreground"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            <span>මුල් පිටුවට</span>
          </Link>
        </div>
      </main>
    );
  }

  const orderedSteps = [...recipe.steps].sort(
    (a, b) => a.step_number - b.step_number
  );
  const activeStepObj =
    typeof selectedTrack === "number"
      ? orderedSteps.find((step) => step.step_number === selectedTrack) ??
        orderedSteps[0]
      : null;

  const activeStepIndex = activeStepObj
    ? orderedSteps.findIndex(
        (step) => step.step_number === activeStepObj.step_number
      )
    : -1;

  const currentStepForAsk =
    activeStepObj?.step_number ?? orderedSteps[0]?.step_number ?? 1;

  const activeAudioUrl = activeStepObj
    ? activeStepObj.audio_url
    : recipe.ingredients_audio_url;

  const activeAudioLabel = activeStepObj
    ? `පියවර ${activeStepObj.step_number} අසන්න`
    : "ද්‍රව්‍ය ලැයිස්තුව අසන්න";

  const isScaled = currentServings !== recipe.base_servings;

  function handlePrevTrack() {
    if (activeStepObj) {
      if (activeStepIndex <= 0) {
        handlePlayTrack("ingredients");
      } else {
        handlePlayTrack(orderedSteps[activeStepIndex - 1].step_number);
      }
    }
  }

  function handleNextTrack() {
    if (selectedTrack === "ingredients" && orderedSteps.length > 0) {
      handlePlayTrack(orderedSteps[0].step_number);
      return;
    }
    if (activeStepIndex >= 0 && activeStepIndex < orderedSteps.length - 1) {
      handlePlayTrack(orderedSteps[activeStepIndex + 1].step_number);
    }
  }

  const hasPrevTrack = selectedTrack !== "ingredients";
  const hasNextTrack =
    (selectedTrack === "ingredients" && orderedSteps.length > 0) ||
    (activeStepIndex >= 0 && activeStepIndex < orderedSteps.length - 1);

  return (
    <div lang="si" className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              aria-label="මුල් පිටුවට යන්න"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:bg-surface-elevated"
            >
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>

            <span
              className={`inline-flex shrink-0 items-center rounded-lg border px-2.5 py-1 text-xs font-medium sm:text-sm ${
                isScaled
                  ? "border-accent-warm-foreground/20 bg-accent-warm text-accent-warm-foreground"
                  : "border-border bg-surface text-foreground"
              }`}
            >
              {currentServings} දෙනෙකුට
            </span>

            {isScaled && (
              <button
                type="button"
                onClick={handleResetServings}
                className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
              >
                මුල් ({recipe.base_servings})
              </button>
            )}
          </div>

          <a
            href={recipe.youtube_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-reference-subtle px-3 py-1.5 text-xs font-medium text-reference hover:opacity-90 sm:text-sm"
          >
            <VideoIcon className="h-4 w-4 shrink-0" />
            <span>YouTube</span>
          </a>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-3.5 px-4 pt-4 pb-24 sm:px-6 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[1.15fr_0.85fr] lg:overflow-hidden lg:pb-4">
        <section className="flex min-h-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
            <div className="min-w-0">
              <h1 className="truncate text-xl font-normal tracking-tight text-foreground sm:text-2xl">
                {recipe.title_si}
              </h1>
              <p className="truncate text-xs text-muted-foreground sm:text-sm">
                {recipe.title_en} · {recipe.cooking_method}
              </p>
            </div>
            <span className="shrink-0 rounded-md border border-border bg-surface-card px-2.5 py-1 text-xs font-medium text-foreground">
              {activeStepObj
                ? `පියවර ${activeStepObj.step_number} / ${orderedSteps.length}`
                : "අවශ්‍ය ද්‍රව්‍ය"}
            </span>
          </div>

          <div className="rounded-xl border border-border bg-surface p-2.5">
            <YouTubePlayer
              videoId={recipe.youtube_video_id}
              title={recipe.title_en}
              startSeconds={videoStartSeconds}
              playTrigger={videoPlayTrigger}
              onPlayStart={handleVideoPlayStart}
            />
          </div>

          <AudioPlayer
            src={activeAudioUrl}
            label={activeAudioLabel}
            playerId="main-stage"
            activePlayerId={activePlayerId}
            onActivate={handleActivatePlayer}
            onPlaybackChange={setIsMainPlaying}
            playTrigger={playTrigger}
            variant="bar"
            onPrev={handlePrevTrack}
            onNext={handleNextTrack}
            hasPrev={hasPrevTrack}
            hasNext={hasNextTrack}
          />

          <div className="thin-scroll rounded-xl border border-border bg-surface p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {activeStepObj
                ? `දැන් උයන පියවර (${activeStepObj.step_number})`
                : "කියවන ද්‍රව්‍ය සටහන"}
            </p>
            <p className="text-base leading-relaxed text-foreground sm:text-lg">
              {activeStepObj
                ? activeStepObj.written_si
                : recipe.ingredients_spoken_script_si}
            </p>
          </div>

          <VoiceAskBar
            recipeId={recipe.id}
            currentStep={currentStepForAsk}
            currentServings={currentServings}
            activePlayerId={activePlayerId}
            onActivatePlayer={handleActivatePlayer}
            onScaleServings={handleScaleServings}
            onSeekVideo={handleSeekVideoOnly}
            className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background p-2 lg:static lg:inset-auto lg:border-t-0 lg:bg-transparent lg:p-0"
          />
        </section>

        <section className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface lg:min-h-0">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {activeTab === "ingredients" ? "Ingredients" : "Cooking steps"}
            </span>

            <div
              role="tablist"
              aria-label="වට්ටෝරු කොටස්"
              className="inline-flex rounded-lg bg-muted p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "ingredients"}
                onClick={() => setActiveTab("ingredients")}
                className={`min-h-8 rounded-md px-3 py-1 text-xs font-medium ${
                  activeTab === "ingredients"
                    ? "bg-surface-card text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                ද්‍රව්‍ය ({displayedIngredients.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "steps"}
                onClick={() => setActiveTab("steps")}
                className={`min-h-8 rounded-md px-3 py-1 text-xs font-medium ${
                  activeTab === "steps"
                    ? "bg-surface-card text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                පියවර ({orderedSteps.length})
              </button>
            </div>
          </div>

          <div className="thin-scroll flex-1 overflow-y-auto p-3.5 sm:p-4">
            {activeTab === "ingredients" ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-medium text-foreground sm:text-lg">
                    අවශ්‍ය ද්‍රව්‍ය
                  </h2>
                  <button
                    type="button"
                    onClick={() => handlePlayTrack("ingredients")}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                      selectedTrack === "ingredients" && isMainPlaying
                        ? "border border-border-strong bg-surface-card text-foreground"
                        : "bg-primary text-primary-foreground hover:opacity-90"
                    }`}
                  >
                    {selectedTrack === "ingredients" && isMainPlaying ? (
                      <>
                        <PauseIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>නවත්වන්න</span>
                      </>
                    ) : (
                      <>
                        <PlayIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>අසන්න</span>
                      </>
                    )}
                  </button>
                </div>

                <ul className="divide-y divide-border">
                  {displayedIngredients.map((ingredient) => (
                    <li
                      key={ingredient.id}
                      className="flex flex-col gap-1.5 py-3 first:pt-1 last:pb-1"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-normal text-foreground sm:text-base">
                          {ingredient.name_si}
                        </span>
                        <span className="shrink-0 rounded-md border border-border bg-surface-card px-2.5 py-0.5 text-xs font-medium text-foreground sm:text-sm">
                          {ingredient.display_quantity_si}
                        </span>
                      </div>

                      {(ingredient.is_estimated ||
                        ingredient.substitution_note_si) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {ingredient.is_estimated && (
                            <span className="inline-flex items-center rounded-md bg-warning-subtle px-2 py-0.5 text-xs font-medium text-warning">
                              දළ ප්‍රමාණය
                            </span>
                          )}
                          {ingredient.substitution_note_si && (
                            <span className="text-xs text-muted-foreground sm:text-sm">
                              {ingredient.substitution_note_si}
                            </span>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ol className="flex flex-col gap-2">
                {orderedSteps.map((step) => (
                  <StepCard
                    key={step.step_number}
                    step={step}
                    isSelected={selectedTrack === step.step_number}
                    isPlaying={
                      selectedTrack === step.step_number && isMainPlaying
                    }
                    onSelectStep={handleSelectStep}
                    onToggleStepPlay={handlePlayTrack}
                    onSeekVideo={handleStepSeekVideo}
                  />
                ))}
              </ol>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
