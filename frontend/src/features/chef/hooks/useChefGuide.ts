"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchYouTubeVideoMetadata } from "@/lib/youtube";
import { fetchRecipe } from "@/services/recipes.service";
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

export function useChefGuide(recipeId: string, shareToken: string) {
  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [channelName, setChannelName] = useState<string>("YouTube Channel");
  const [homeownerNote, setHomeownerNote] = useState<string | null>(null);
  const [displayedIngredients, setDisplayedIngredients] = useState<
    LocalizedIngredient[]
  >([]);
  const [displayedSteps, setDisplayedSteps] = useState<LocalizedStep[]>([]);
  const [currentServings, setCurrentServings] = useState<number>(4);
  const [appliedChanges, setAppliedChanges] = useState<string[]>([]);

  const [selectedTrack, setSelectedTrack] = useState<"ingredients" | number>(1);
  const [playTrigger, setPlayTrigger] = useState(0);
  const [isMainPlaying, setIsMainPlaying] = useState(false);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);

  const [videoStartSeconds, setVideoStartSeconds] = useState(0);
  const [videoPlayTrigger, setVideoPlayTrigger] = useState(0);

  const [largeSinhalaText, setLargeSinhalaText] = useState(false);
  const [showEnglishRef, setShowEnglishRef] = useState(false);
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
        setRecipe(loaded);
        setDisplayedIngredients(loaded.ingredients);
        setDisplayedSteps(sortedSteps);
        setCurrentServings(loaded.base_servings);
        setAppliedChanges(loaded.applied_changes ?? []);
        setHomeownerNote(
          loaded.homeowner_note ?? readSessionHomeownerNote(recipeId)
        );
        setSelectedTrack(sortedSteps[0]?.step_number ?? "ingredients");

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
    (targetServings: number, ingredients: LocalizedIngredient[]) => {
      setCurrentServings(targetServings);
      setDisplayedIngredients(ingredients);
      setAppliedChanges((prev) => {
        const filtered = prev.filter((item) => !item.includes("දෙනෙකුට"));
        return [...filtered, `${targetServings} දෙනෙකුට`];
      });
    },
    []
  );

  const handleUpdateRecipe = useCallback(
    (update: {
      ingredients?: LocalizedIngredient[] | null;
      steps?: LocalizedStep[] | null;
      homeownerNote?: string | null;
      appliedChangeLabel?: string | null;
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
      if (update.homeownerNote !== undefined) {
        setHomeownerNote(update.homeownerNote);
      }
      if (update.appliedChangeLabel) {
        appendAppliedChange(update.appliedChangeLabel);
      }
    },
    [appendAppliedChange]
  );

  const handleResetChanges = useCallback(() => {
    if (!recipe) {
      return;
    }
    const sortedSteps = [...recipe.steps].sort(
      (a, b) => a.step_number - b.step_number
    );
    setCurrentServings(recipe.base_servings);
    setDisplayedIngredients(recipe.ingredients);
    setDisplayedSteps(sortedSteps);
    setHomeownerNote(
      recipe.homeowner_note ?? readSessionHomeownerNote(recipe.id)
    );
    setAppliedChanges([]);
  }, [recipe]);

  const handleSeekVideoOnly = useCallback((timestampSeconds: number) => {
    setVideoStartSeconds(timestampSeconds);
    setVideoPlayTrigger((value) => value + 1);
  }, []);

  const handleStepSeekVideo = useCallback(
    (stepNumber: number, timestampSeconds: number) => {
      setSelectedTrack(stepNumber);
      setVideoStartSeconds(timestampSeconds);
      setVideoPlayTrigger((value) => value + 1);
    },
    []
  );

  const handleVideoPlayStart = useCallback(() => {
    setActivePlayerId("youtube-video");
  }, []);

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

  const currentStepForAsk =
    activeStepObj?.step_number ?? displayedSteps[0]?.step_number ?? 1;

  const activeAudioUrl = activeStepObj
    ? activeStepObj.audio_url
    : (recipe?.ingredients_audio_url ?? "");

  const activeAudioTitle = "සිංහල හඬ · Listen";

  const activeAudioSubtitle = activeStepObj
    ? `Step ${activeStepIndex + 1}/${displayedSteps.length}${
        activeStepObj.stage_label_si ? ` · ${activeStepObj.stage_label_si}` : ""
      }`
    : `අමුද්‍රව්‍ය · Ingredients (${displayedIngredients.length})`;

  const handlePrevTrack = useCallback(() => {
    if (activeStepObj) {
      if (activeStepIndex <= 0) {
        handlePlayTrack("ingredients");
      } else {
        handlePlayTrack(displayedSteps[activeStepIndex - 1].step_number);
      }
    }
  }, [activeStepIndex, activeStepObj, displayedSteps, handlePlayTrack]);

  const handleNextTrack = useCallback(() => {
    if (selectedTrack === "ingredients" && displayedSteps.length > 0) {
      handlePlayTrack(displayedSteps[0].step_number);
      return;
    }
    if (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1) {
      handlePlayTrack(displayedSteps[activeStepIndex + 1].step_number);
    }
  }, [activeStepIndex, displayedSteps, handlePlayTrack, selectedTrack]);

  const handleRestartAudio = useCallback(() => {
    const firstTrack = displayedSteps[0]?.step_number ?? "ingredients";
    setSelectedTrack(firstTrack);
    setPlayTrigger((value) => value + 1);
  }, [displayedSteps]);

  const handleTrackEnded = useCallback(() => {
    if (selectedTrack === "ingredients" && displayedSteps.length > 0) {
      handlePlayTrack(displayedSteps[0].step_number);
      return;
    }
    if (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1) {
      handlePlayTrack(displayedSteps[activeStepIndex + 1].step_number);
    }
  }, [activeStepIndex, displayedSteps, handlePlayTrack, selectedTrack]);

  const hasPrevTrack = selectedTrack !== "ingredients";
  const hasNextTrack =
    (selectedTrack === "ingredients" && displayedSteps.length > 0) ||
    (activeStepIndex >= 0 && activeStepIndex < displayedSteps.length - 1);

  return {
    recipe,
    channelName,
    homeownerNote,
    displayedIngredients,
    displayedSteps,
    currentServings,
    appliedChanges,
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
    handleResetChanges,
    handleSeekVideoOnly,
    handleStepSeekVideo,
    handleVideoPlayStart,
    handleSelectStep,
    handlePlayTrack,
    handlePrevTrack,
    handleNextTrack,
    handleRestartAudio,
    handleTrackEnded,
  };
}
