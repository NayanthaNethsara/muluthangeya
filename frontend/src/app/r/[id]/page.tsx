"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AudioPlayer } from "@/components/AudioPlayer";
import { AlertIcon, VideoIcon } from "@/components/Icons";
import { StepCard } from "@/components/StepCard";
import { VoiceAskBar } from "@/components/VoiceAskBar";
import {
  LocalizedIngredient,
  RecipeResponse,
  fetchRecipe,
} from "@/lib/api";

export default function ChefRecipePage() {
  const params = useParams<{ id: string }>();
  const recipeId = params?.id ?? "";

  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [displayedIngredients, setDisplayedIngredients] = useState<
    LocalizedIngredient[]
  >([]);
  const [currentServings, setCurrentServings] = useState<number>(4);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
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
        setCurrentStep(loaded.steps[0]?.step_number ?? 1);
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

  const handleActivateStep = useCallback(
    (stepNumber: number, playerId: string) => {
      setCurrentStep(stepNumber);
      setActivePlayerId(playerId);
    },
    []
  );

  const handleScaleServings = useCallback(
    (targetServings: number, ingredients: LocalizedIngredient[]) => {
      setCurrentServings(targetServings);
      setDisplayedIngredients(ingredients);
    },
    []
  );

  function handleResetServings() {
    if (!recipe) {
      return;
    }
    setCurrentServings(recipe.base_servings);
    setDisplayedIngredients(recipe.ingredients);
  }

  if (isLoading) {
    return (
      <main
        lang="si"
        className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-4 px-4 py-12"
      >
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-border bg-surface p-6 text-center"
        >
          <p className="text-lg font-semibold text-foreground">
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
        className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-4 px-4 py-12"
      >
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-destructive bg-destructive-subtle p-6 text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertIcon className="h-5 w-5 shrink-0" />
            <h1 className="text-xl font-bold">වට්ටෝරුව හමු නොවීය</h1>
          </div>
          <p className="text-base">
            {errorMessage || "මෙම වට්ටෝරුව සොයාගැනීමට නොහැකි විය."}
          </p>
        </div>
      </main>
    );
  }

  const isScaled = currentServings !== recipe.base_servings;

  return (
    <div lang="si" className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-bold leading-snug text-foreground sm:text-3xl">
              {recipe.title_si}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${
                  isScaled
                    ? "bg-primary-subtle text-primary border border-primary"
                    : "bg-surface-elevated text-foreground border border-border"
                }`}
              >
                පුද්ගලයින් {currentServings} දෙනෙකුට
              </span>
              {isScaled && (
                <button
                  type="button"
                  onClick={handleResetServings}
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  මුල් ප්‍රමාණයට ({recipe.base_servings})
                </button>
              )}
            </div>
          </div>

          <a
            href={recipe.youtube_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-reference bg-reference-subtle px-4 py-3 text-base font-semibold text-reference hover:opacity-90"
          >
            <VideoIcon className="h-5 w-5 shrink-0" />
            <span>මුල් වීඩියෝව බලන්න</span>
          </a>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-6">
        <section
          aria-labelledby="ingredients-heading"
          className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3">
            <h2
              id="ingredients-heading"
              className="text-xl font-bold text-foreground"
            >
              අවශ්‍ය ද්‍රව්‍ය
            </h2>
            <AudioPlayer
              src={recipe.ingredients_audio_url}
              label="ද්‍රව්‍ය ලැයිස්තුව අසන්න"
              playerId="ingredients"
              activePlayerId={activePlayerId}
              onActivate={handleActivatePlayer}
            />
          </div>

          <ul className="divide-y divide-border">
            {displayedIngredients.map((ingredient) => (
              <li
                key={ingredient.id}
                className="flex flex-col gap-1.5 py-3 first:pt-1 last:pb-1"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-base font-semibold text-foreground">
                    {ingredient.name_si}
                  </span>
                  <span className="shrink-0 text-base font-bold text-primary">
                    {ingredient.display_quantity_si}
                  </span>
                </div>

                {(ingredient.is_estimated || ingredient.substitution_note_si) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {ingredient.is_estimated && (
                      <span className="inline-flex items-center rounded-md border border-warning bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-warning">
                        දළ ප්‍රමාණය
                      </span>
                    )}
                    {ingredient.substitution_note_si && (
                      <span className="text-sm text-muted-foreground">
                        {ingredient.substitution_note_si}
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="steps-heading"
          className="flex flex-col gap-4 pb-4"
        >
          <h2 id="steps-heading" className="text-xl font-bold text-foreground">
            පිසින ආකාරය
          </h2>
          <ol className="flex flex-col gap-4">
            {recipe.steps.map((step) => (
              <StepCard
                key={step.step_number}
                step={step}
                youtubeVideoId={recipe.youtube_video_id}
                isActive={currentStep === step.step_number}
                activePlayerId={activePlayerId}
                onActivateStep={handleActivateStep}
              />
            ))}
          </ol>
        </section>
      </main>

      <VoiceAskBar
        recipeId={recipe.id}
        currentStep={currentStep}
        currentServings={currentServings}
        activePlayerId={activePlayerId}
        onActivatePlayer={handleActivatePlayer}
        onScaleServings={handleScaleServings}
      />
    </div>
  );
}
