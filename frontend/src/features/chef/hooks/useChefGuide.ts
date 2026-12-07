"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchYouTubeVideoMetadata } from "@/lib/youtube";
import { fetchRecipe, resetRecipeToDefault } from "@/services/recipes.service";
import { LocalizedIngredient, LocalizedStep, RecipeResponse } from "@/types";

function readSessionHomeownerNote(recipeId: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage.getItem(`muluthangeya_note_${recipeId}`);
  } catch {
    return null;
  }
}

export type ChefViewMode = "guided" | "overview";
export type CookStage = "prep" | number | "done";

export function useChefGuide(recipeId: string, shareToken: string) {
  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [channelName, setChannelName] = useState<string>("YouTube Channel");
  const [homeownerNote, setHomeownerNote] = useState<string | null>(null);
  const [displayedIngredients, setDisplayedIngredients] = useState<
    LocalizedIngredient[]
  >([]);
  const [displayedSteps, setDisplayedSteps] = useState<LocalizedStep[]>([]);
  const [ingredientsAudioUrl, setIngredientsAudioUrl] = useState<string>("");
  const [currentServings, setCurrentServings] = useState<number>(4);
  const [appliedChanges, setAppliedChanges] = useState<string[]>([]);
  const [isModified, setIsModified] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const [viewMode, setViewMode] = useState<ChefViewMode>("guided");
  const [cookStage, setCookStage] = useState<CookStage>("prep");
  const [checkedIngredientIds, setCheckedIngredientIds] = useState<string[]>(
    []
  );
  const [isVideoExpanded, setIsVideoExpanded] = useState(false);

  const [selectedTrack, setSelectedTrack] = useState<"ingredients" | number>(
    "ingredients"
  );
  const [playTrigger, setPlayTrigger] = useState(0);
  const [isMainPlaying, setIsMainPlaying] = useState(false);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);

  const [videoStartSeconds, setVideoStartSeconds] = useState(0);
  const [videoPlayTrigger, setVideoPlayTrigger] = useState(0);

  const [largeSinhalaText, setLargeSinhalaText] = useState(false);
  const [showEnglishRef, setShowEnglishRef] = useState(true);
  const [isAiChatOpen, setIsAiChatOpen] = useState(false);

  const hasShareToken = shareToken.trim().length > 0;
  const [isLoading, setIsLoading] = useState(hasShareToken);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!recipeId || !hasShareToken) {
      return;
    }
    let isCancelled = false;

    async function load() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const loaded = await fetchRecipe(recipeId, shareToken);
        if (isCancelled) {
          return;
        }
        const sortedSteps = [...loaded.steps].sort(
          (a, b) => a.step_number - b.step_number
        );
        const loadedChanges = loaded.applied_changes ?? [];
        setRecipe(loaded);
        setDisplayedIngredients(loaded.ingredients);
        setDisplayedSteps(sortedSteps);
        setIngredientsAudioUrl(loaded.ingredients_audio_url);
        setCurrentServings(loaded.current_servings ?? loaded.base_servings);
        setAppliedChanges(loadedChanges);
        setIsModified(
          Boolean(loaded.is_modified || loadedChanges.length > 0)
        );
        setHomeownerNote(
          loaded.homeowner_note ?? readSessionHomeownerNote(recipeId)
        );
        setCookStage("prep");
        setSelectedTrack("ingredients");
        setIsVideoExpanded(false);

        if (loaded.channel_name) {
          setChannelName(loaded.channel_name);
        } else {
          fetchYouTubeVideoMetadata(
            loaded.youtube_video_id,
            loaded.youtube_url
          ).then((metadata) => {
            if (!isCancelled) {
              setChannelName(metadata.channelName);
            }
          });
        }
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
  }, [hasShareToken, recipeId, shareToken]);

  const handleActivatePlayer = useCallback((playerId: string) => {
    setActivePlayerId(playerId);
  }, []);

  const appendAppliedChange = useCallback((label: string) => {
    setAppliedChanges((prev) => (prev.includes(label) ? prev : [...prev, label]));
  }, []);

  const handleScaleServings = useCallback(
    (
      targetServings: number,
      ingredients: LocalizedIngredient[],
      options?: {
        ingredientsAudioUrl?: string | null;
        appliedChanges?: string[] | null;
        isModified?: boolean | null;
      }
    ) => {
      setCurrentServings(targetServings);
      setDisplayedIngredients(ingredients);
      if (options?.ingredientsAudioUrl) {
        setIngredientsAudioUrl(options.ingredientsAudioUrl);
      }
      if (options?.appliedChanges) {
        setAppliedChanges(options.appliedChanges);
      } else {
        setAppliedChanges((prev) => {
          const filtered = prev.filter((item) => !item.includes("දෙනෙකුට"));
          return [...filtered, `${targetServings} දෙනෙකුට`];
        });
      }
      setIsModified(options?.isModified ?? true);
    },
    []
  );

  const handleUpdateRecipe = useCallback(
    (update: {
      ingredients?: LocalizedIngredient[] | null;
      steps?: LocalizedStep[] | null;
      ingredientsAudioUrl?: string | null;
      homeownerNote?: string | null;
      appliedChangeLabel?: string | null;
      appliedChanges?: string[] | null;
      isModified?: boolean | null;
    }) => {
      if (update.ingredients) {
        setDisplayedIngredients(update.ingredients);
      }
      if (update.steps) {
        const sorted = [...update.steps].sort(
          (a, b) => a.step_number - b.step_number
        );
        setDisplayedSteps(sorted);
      }
      if (update.ingredientsAudioUrl) {
        setIngredientsAudioUrl(update.ingredientsAudioUrl);
      }
      if (update.homeownerNote !== undefined) {
        setHomeownerNote(update.homeownerNote);
      }
      if (update.appliedChanges) {
        setAppliedChanges(update.appliedChanges);
      } else if (update.appliedChangeLabel) {
        appendAppliedChange(update.appliedChangeLabel);
      }
      setIsModified(update.isModified ?? true);
    },
    [appendAppliedChange]
  );

  const handleApplyRestoredRecipe = useCallback(
    (restored: {
      targetServings?: number | null;
      ingredients?: LocalizedIngredient[] | null;
      steps?: LocalizedStep[] | null;
      ingredientsAudioUrl?: string | null;
      homeownerNote?: string | null;
    }) => {
      if (restored.ingredients) {
        setDisplayedIngredients(restored.ingredients);
      }
      if (restored.steps) {
        const sorted = [...restored.steps].sort(
          (a, b) => a.step_number - b.step_number
        );
        setDisplayedSteps(sorted);
      }
      if (restored.ingredientsAudioUrl) {
        setIngredientsAudioUrl(restored.ingredientsAudioUrl);
      }
      if (typeof restored.targetServings === "number") {
        setCurrentServings(restored.targetServings);
      }
      if (restored.homeownerNote !== undefined) {
        setHomeownerNote(restored.homeownerNote);
      }
      setAppliedChanges([]);
      setIsModified(false);
    },
    []
  );

  const handleResetChanges = useCallback(async () => {
    if (!recipe || isResetting) {
      return;
    }
    const token = recipe.share_token || shareToken;
    setIsResetting(true);
    try {
      const restored = await resetRecipeToDefault(recipe.id, token);
      const sortedSteps = [...restored.steps].sort(
        (a, b) => a.step_number - b.step_number
      );
      setRecipe(restored);
      setCurrentServings(restored.current_servings ?? restored.base_servings);
      setDisplayedIngredients(restored.ingredients);
      setDisplayedSteps(sortedSteps);
      setIngredientsAudioUrl(restored.ingredients_audio_url);
      setHomeownerNote(
        restored.homeowner_note ?? readSessionHomeownerNote(restored.id)
      );
      setAppliedChanges(restored.applied_changes ?? []);
      setIsModified(Boolean(restored.is_modified));
    } finally {
      setIsResetting(false);
    }
  }, [isResetting, recipe, shareToken]);

  const toggleIngredientChecked = useCallback((ingredientId: string) => {
    setCheckedIngredientIds((prev) =>
      prev.includes(ingredientId)
        ? prev.filter((item) => item !== ingredientId)
        : [...prev, ingredientId]
    );
  }, []);

  const handleGoToPrep = useCallback(() => {
    setViewMode("guided");
    setCookStage("prep");
    setSelectedTrack("ingredients");
    setIsVideoExpanded(false);
    setActivePlayerId("pause-request");
  }, []);

  const handleGoToStepIndex = useCallback(
    (stepIndex: number) => {
      if (displayedSteps.length === 0) {
        setCookStage("done");
        setIsVideoExpanded(false);
        setActivePlayerId("pause-request");
        return;
      }
      const clampedIndex = Math.max(
        0,
        Math.min(displayedSteps.length - 1, stepIndex)
      );
      const targetStep = displayedSteps[clampedIndex];
      setViewMode("guided");
      setCookStage(clampedIndex);
      setSelectedTrack(targetStep.step_number);
      setIsVideoExpanded(false);
      setActivePlayerId("pause-request");
    },
    [displayedSteps]
  );

  const handleStartCooking = useCallback(() => {
    handleGoToStepIndex(0);
  }, [handleGoToStepIndex]);

  const handleNextStage = useCallback(() => {
    if (cookStage === "prep") {
      handleGoToStepIndex(0);
      return;
    }
    if (typeof cookStage === "number") {
      if (cookStage < displayedSteps.length - 1) {
        handleGoToStepIndex(cookStage + 1);
      } else {
        setCookStage("done");
        setIsVideoExpanded(false);
        setActivePlayerId("pause-request");
      }
    }
  }, [cookStage, displayedSteps.length, handleGoToStepIndex]);

  const handlePrevStage = useCallback(() => {
    if (cookStage === "done") {
      if (displayedSteps.length > 0) {
        handleGoToStepIndex(displayedSteps.length - 1);
      } else {
        handleGoToPrep();
      }
      return;
    }
    if (typeof cookStage === "number") {
      if (cookStage > 0) {
        handleGoToStepIndex(cookStage - 1);
      } else {
        handleGoToPrep();
      }
    }
  }, [cookStage, displayedSteps.length, handleGoToPrep, handleGoToStepIndex]);

  const handleOpenStepVideo = useCallback(
    (stepNumber: number, timestampSeconds: number) => {
      setSelectedTrack(stepNumber);
      setIsVideoExpanded(true);
      setActivePlayerId("youtube-video");
      setVideoStartSeconds(Math.max(0, timestampSeconds));
      setVideoPlayTrigger((value) => value + 1);
    },
    []
  );

  const handleCloseVideo = useCallback(() => {
    setIsVideoExpanded(false);
  }, []);

  const handleSeekVideoOnly = useCallback(
    (timestampSeconds: number) => {
      const clampedSeconds = Math.max(0, timestampSeconds);
      if (displayedSteps.length > 0) {
        let matchedIdx = 0;
        for (let idx = 0; idx < displayedSteps.length; idx += 1) {
          const step = displayedSteps[idx];
          if (!step.is_inferred && step.timestamp_seconds <= clampedSeconds) {
            matchedIdx = idx;
          }
        }
        setCookStage(matchedIdx);
        setSelectedTrack(displayedSteps[matchedIdx].step_number);
      }
      setIsVideoExpanded(true);
      setActivePlayerId("youtube-video");
      setVideoStartSeconds(clampedSeconds);
      setVideoPlayTrigger((value) => value + 1);
    },
    [displayedSteps]
  );

  const handleStepSeekVideo = useCallback(
    (stepNumber: number, timestampSeconds: number) => {
      handleOpenStepVideo(stepNumber, timestampSeconds);
    },
    [handleOpenStepVideo]
  );

  const handleVideoPlayStart = useCallback(() => {
    setActivePlayerId("youtube-video");
  }, []);

  const handleVideoTimeUpdate = useCallback(
    (currentTimeSeconds: number) => {
      if (isMainPlaying || displayedSteps.length === 0) {
        return;
      }
      let matchedIndex = -1;
      for (let idx = 0; idx < displayedSteps.length; idx += 1) {
        const step = displayedSteps[idx];
        if (!step.is_inferred && step.timestamp_seconds <= currentTimeSeconds) {
          matchedIndex = idx;
        }
      }
      if (matchedIndex < 0) {
        return;
      }
      const matchedStepNumber = displayedSteps[matchedIndex].step_number;
      setSelectedTrack((prev) =>
        prev === matchedStepNumber ? prev : matchedStepNumber
      );
      if (viewMode === "guided" && typeof cookStage === "number") {
        setCookStage((prev) => (prev === matchedIndex ? prev : matchedIndex));
      }
    },
    [cookStage, displayedSteps, isMainPlaying, viewMode]
  );

  const handleSelectStep = useCallback((stepNumber: number) => {
    setSelectedTrack(stepNumber);
  }, []);

  const handlePlayTrack = useCallback(
    (track: "ingredients" | number) => {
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
    },
    [activePlayerId, isMainPlaying, selectedTrack]
  );

  const activeStepObj =
    typeof selectedTrack === "number"
      ? displayedSteps.find((step) => step.step_number === selectedTrack) ??
        displayedSteps[0] ??
        null
      : null;

  const activeStepIndex = activeStepObj
    ? displayedSteps.findIndex(
        (step) => step.step_number === activeStepObj.step_number
      )
    : -1;

  const guidedStepObj =
    typeof cookStage === "number"
      ? displayedSteps[cookStage] ?? displayedSteps[0] ?? null
      : null;

  const currentStepForAsk =
    viewMode === "guided"
      ? guidedStepObj?.step_number ?? 1
      : activeStepObj?.step_number ?? displayedSteps[0]?.step_number ?? 1;

  const activeAudioUrl =
    viewMode === "guided"
      ? typeof cookStage === "number"
        ? guidedStepObj?.audio_url ?? ""
        : ingredientsAudioUrl
      : activeStepObj
        ? activeStepObj.audio_url
        : ingredientsAudioUrl;

  const activeAudioTitle = "සිංහල හඬ · Listen";

  const activeAudioSubtitle =
    viewMode === "guided"
      ? typeof cookStage === "number" && guidedStepObj
        ? `පියවර ${cookStage + 1}/${displayedSteps.length}${
            guidedStepObj.stage_label_si
              ? ` · ${guidedStepObj.stage_label_si}`
              : ""
          }`
        : `අමුද්‍රව්‍ය · Ingredients (${displayedIngredients.length})`
      : activeStepObj
        ? `Step ${activeStepIndex + 1}/${displayedSteps.length}${
            activeStepObj.stage_label_si
              ? ` · ${activeStepObj.stage_label_si}`
              : ""
          }`
        : `අමුද්‍රව්‍ය · Ingredients (${displayedIngredients.length})`;

  const handlePrevTrack = useCallback(() => {
    if (viewMode === "guided") {
      handlePrevStage();
      return;
    }
    if (activeStepObj) {
      if (activeStepIndex <= 0) {
        handlePlayTrack("ingredients");
      } else {
        handlePlayTrack(displayedSteps[activeStepIndex - 1].step_number);
      }
    }
  }, [
    activeStepIndex,
    activeStepObj,
    displayedSteps,
    handlePlayTrack,
    handlePrevStage,
    viewMode,
  ]);

  const handleNextTrack = useCallback(() => {
    if (viewMode === "guided") {
      handleNextStage();
      return;
    }
    if (selectedTrack === "ingredients" && displayedSteps.length > 0) {
      handlePlayTrack(displayedSteps[0].step_number);
      return;
    }
    if (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1) {
      handlePlayTrack(displayedSteps[activeStepIndex + 1].step_number);
    }
  }, [
    activeStepIndex,
    displayedSteps,
    handleNextStage,
    handlePlayTrack,
    selectedTrack,
    viewMode,
  ]);

  const handleRestartAudio = useCallback(() => {
    if (viewMode === "guided") {
      const trackToPlay =
        typeof cookStage === "number" && guidedStepObj
          ? guidedStepObj.step_number
          : "ingredients";
      setSelectedTrack(trackToPlay);
      setPlayTrigger((value) => value + 1);
      return;
    }
    const firstTrack = displayedSteps[0]?.step_number ?? "ingredients";
    setSelectedTrack(firstTrack);
    setPlayTrigger((value) => value + 1);
  }, [cookStage, displayedSteps, guidedStepObj, viewMode]);

  const handleTrackEnded = useCallback(() => {
    if (viewMode === "guided") {
      return;
    }
    if (selectedTrack === "ingredients" && displayedSteps.length > 0) {
      handlePlayTrack(displayedSteps[0].step_number);
      return;
    }
    if (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1) {
      handlePlayTrack(displayedSteps[activeStepIndex + 1].step_number);
    }
  }, [activeStepIndex, displayedSteps, handlePlayTrack, selectedTrack, viewMode]);

  const hasPrevTrack =
    viewMode === "guided"
      ? cookStage !== "prep"
      : selectedTrack !== "ingredients";
  const hasNextTrack =
    viewMode === "guided"
      ? cookStage !== "done"
      : (selectedTrack === "ingredients" && displayedSteps.length > 0) ||
        (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1);

  return {
    recipe,
    channelName,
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
    isLoading: hasShareToken && isLoading,
    errorMessage: hasShareToken
      ? errorMessage
      : "මෙම වට්ටෝරු සබැඳිය අවලංගුයි හෝ ආරක්ෂක කේතය නොමැත. නිවැරදි සබැඳිය නැවත ලබාගන්න.",
    activeStepObj,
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
    handleStartCooking,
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
    handleSelectStep,
    handlePlayTrack,
    handlePrevTrack,
    handleNextTrack,
    handleRestartAudio,
    handleTrackEnded,
  };
}
