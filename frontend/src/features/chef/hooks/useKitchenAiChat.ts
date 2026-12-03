"use client";

import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { askKitchenAssistant } from "@/services/assistant.service";
import { ChatMessage, LocalizedIngredient, LocalizedStep } from "@/types";

export interface QuickChipItem {
  id: string;
  sinhalaLabel: string;
  englishLabel: string;
  prompt: string;
}

export const AI_QUICK_CHIPS: QuickChipItem[] = [
  {
    id: "mild",
    sinhalaLabel: "මිරිස් අඩු කරන්න",
    englishLabel: "Make mild",
    prompt: "මිරිස් සහ සැර අඩු කරන්න (Make it mild / less spicy)",
  },
  {
    id: "double",
    sinhalaLabel: "ප්‍රමාණය දෙගුණ කරන්න (×2)",
    englishLabel: "Double ×2",
    prompt: "අමුද්‍රව්‍ය ප්‍රමාණය දෙගුණ කරන්න (Double recipe portions)",
  },
  {
    id: "spicy",
    sinhalaLabel: "සැර වැඩි කරන්න",
    englishLabel: "Sri Lankan spicy",
    prompt: "ශ්‍රී ලාංකික රසයට සැර වැඩි කරන්න (Make it spicier)",
  },
  {
    id: "simplify",
    sinhalaLabel: "පියවර සරල කරන්න",
    englishLabel: "Simplify steps",
    prompt: "සිංහල පියවර තවත් කෙටි සහ සරල කරන්න (Simplify Sinhala steps)",
  },
  {
    id: "subs",
    sinhalaLabel: "ආදේශක මොනවාද?",
    englishLabel: "Substitutes?",
    prompt: "මෙහි අමුද්‍රව්‍ය වෙනුවට ගත හැකි ආදේශක මොනවාද?",
  },
  {
    id: "time",
    sinhalaLabel: "කොපමණ වේලාවක් යයිද?",
    englishLabel: "Total time?",
    prompt: "මෙය සෑදීමට කොපමණ වේලාවක් ගතවේද?",
  },
];

function createWelcomeMessage(recipeId: string): ChatMessage {
  return {
    id: `welcome-${recipeId}`,
    role: "assistant",
    textSi:
      "ආයුබෝවන්! මෙම ආහාර වට්ටෝරුව ගැන ඕනෑම ප්‍රශ්නයක් අසන්න, නැතහොත් ප්‍රමාණය වෙනස් කිරීම හෝ ආදේශක ගැන කෙලින්ම විමසන්න.",
    textEn:
      "Ask anything about this recipe or request portion scaling and kitchen adjustments.",
    timestamp: "Now",
  };
}

function resolveSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") {
    return "";
  }
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return mimeType;
    }
  }
  return "";
}

interface UseKitchenAiChatOptions {
  recipeId: string;
  shareToken: string;
  currentStep: number;
  currentServings: number;
  onScaleServings: (
    targetServings: number,
    ingredients: LocalizedIngredient[],
    options?: {
      ingredientsAudioUrl?: string | null;
      appliedChanges?: string[] | null;
      isModified?: boolean | null;
    }
  ) => void;
  onUpdateRecipe: (update: {
    ingredients?: LocalizedIngredient[] | null;
    steps?: LocalizedStep[] | null;
    ingredientsAudioUrl?: string | null;
    homeownerNote?: string | null;
    appliedChangeLabel?: string | null;
    appliedChanges?: string[] | null;
    isModified?: boolean | null;
  }) => void;
  onApplyRestoredRecipe: (restored: {
    targetServings?: number | null;
    ingredients?: LocalizedIngredient[] | null;
    steps?: LocalizedStep[] | null;
    ingredientsAudioUrl?: string | null;
    homeownerNote?: string | null;
  }) => void;
  onResetChanges: () => Promise<void>;
}

export function useKitchenAiChat({
  recipeId,
  shareToken,
  currentStep,
  currentServings,
  onScaleServings,
  onUpdateRecipe,
  onApplyRestoredRecipe,
  onResetChanges,
}: UseKitchenAiChatOptions) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const pressStartTimeRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const discardRecordingRef = useRef(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createWelcomeMessage(recipeId),
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      discardRecordingRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const submitQuestion = useCallback(
    async (params: { text?: string; audioBlob?: Blob }) => {
      const cleanedText = params.text?.trim();
      if ((!cleanedText && !params.audioBlob) || isThinking) {
        return;
      }

      const nowLabel = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        textSi: cleanedText || "හඬ පණිවිඩය යවන ලදී",
        timestamp: nowLabel,
      };

      setMessages((prev) => [...prev, userMessage]);
      setInputValue("");
      setErrorMessage(null);
      setIsThinking(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const reply = await askKitchenAssistant({
          recipeId,
          shareToken,
          currentStep,
          currentServings,
          questionText: cleanedText,
          audioBlob: params.audioBlob,
          signal: controller.signal,
        });

        let videoMoment: ChatMessage["videoMoment"] | undefined;
        let resolvedChangeLabel = reply.applied_change_label || undefined;

        for (const action of reply.ui_actions) {
          if (
            action.type === "scale_servings" &&
            action.target_servings &&
            action.ingredients
          ) {
            onScaleServings(action.target_servings, action.ingredients, {
              ingredientsAudioUrl: action.ingredients_audio_url,
              appliedChanges: action.applied_changes,
              isModified: action.is_modified,
            });
            resolvedChangeLabel =
              resolvedChangeLabel ||
              action.applied_change_label ||
              `${action.target_servings} දෙනෙකුට`;
          } else if (action.type === "update_recipe") {
            onUpdateRecipe({
              ingredients: action.ingredients,
              steps: action.steps,
              ingredientsAudioUrl: action.ingredients_audio_url,
              homeownerNote: action.homeowner_note,
              appliedChangeLabel: action.applied_change_label,
              appliedChanges: action.applied_changes,
              isModified: action.is_modified,
            });
            resolvedChangeLabel =
              resolvedChangeLabel ||
              action.applied_change_label ||
              "පිටුව යාවත්කාලීන කළා";
          } else if (action.type === "reset_recipe") {
            onApplyRestoredRecipe({
              targetServings: action.target_servings,
              ingredients: action.ingredients,
              steps: action.steps,
              ingredientsAudioUrl: action.ingredients_audio_url,
              homeownerNote: action.homeowner_note,
            });
            resolvedChangeLabel =
              resolvedChangeLabel ||
              action.applied_change_label ||
              "මුල් වට්ටෝරුවට";
          } else if (
            action.type === "show_video_moment" &&
            typeof action.timestamp_seconds === "number"
          ) {
            videoMoment = {
              timestampSeconds: action.timestamp_seconds,
              labelSi: action.label_si || "වීඩියෝවේ මෙම කොටස බලන්න",
            };
          }
        }

        const assistantMessage: ChatMessage = {
          id: `ai-${Date.now()}`,
          role: "assistant",
          textSi: reply.answer_text_si,
          textEn: reply.answer_text_en || undefined,
          audioUrl: reply.answer_audio_url || undefined,
          appliedChangeLabel: resolvedChangeLabel,
          videoMoment,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        };

        setMessages((prev) => [...prev, assistantMessage]);
      } catch (error) {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "ප්‍රශ්නය යැවීමේදී දෝෂයක් ඇතිවිය. නැවත උත්සාහ කරන්න."
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsThinking(false);
      }
    },
    [
      currentServings,
      currentStep,
      isThinking,
      onApplyRestoredRecipe,
      onScaleServings,
      onUpdateRecipe,
      recipeId,
      shareToken,
    ]
  );

  async function startRecording() {
    if (isThinking || isRecording) {
      return;
    }
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMessage(
        "මෙම බ්‍රව්සරයේ හඬ පටිගත කිරීමට සහාය නොදක්වයි. ටයිප් කර අසන්න."
      );
      return;
    }

    setErrorMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = resolveSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const recordedType = recorder.mimeType || mimeType || "audio/webm";
        const shouldDiscard = discardRecordingRef.current;
        discardRecordingRef.current = false;
        const audioBlob = new Blob(chunksRef.current, { type: recordedType });
        chunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setIsRecording(false);
        if (!shouldDiscard && audioBlob.size > 0) {
          void submitQuestion({ audioBlob });
        }
      };

      discardRecordingRef.current = false;
      recorderRef.current = recorder;
      pressStartTimeRef.current = Date.now();
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMessage(
        "මයික්‍රෆෝනය සඳහා අවසර ලැබුණේ නැත. ප්‍රශ්නය ටයිප් කර අසන්න."
      );
      setIsRecording(false);
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  function cancelRecording() {
    discardRecordingRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    } else {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      chunksRef.current = [];
      setIsRecording(false);
    }
  }

  const cancelPendingRequest = useCallback(() => {
    if (!abortControllerRef.current) {
      return;
    }
    abortControllerRef.current.abort();
    abortControllerRef.current = null;
    setIsThinking(false);
    setMessages((prev) => [
      ...prev,
      {
        id: `stopped-${Date.now()}`,
        role: "assistant",
        textSi: "පිළිතුර නවත්වන ලදී.",
        textEn: "Stopped.",
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ]);
  }, []);

  function handleMicPointerDown() {
    if (isRecording) {
      stopRecording();
      return;
    }
    void startRecording();
  }

  function handleMicPointerUp() {
    if (!isRecording) {
      return;
    }
    const heldMilliseconds = Date.now() - pressStartTimeRef.current;
    if (heldMilliseconds >= 400) {
      stopRecording();
    }
  }

  function handleMicKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (isRecording) {
        stopRecording();
      } else {
        void startRecording();
      }
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inputValue.trim() || isThinking) {
      return;
    }
    void submitQuestion({ text: inputValue });
  }

  function handleTextKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  }

  async function handleResetOriginal() {
    setErrorMessage(null);
    try {
      await onResetChanges();
      setMessages((prev) => [
        ...prev,
        {
          id: `reset-${Date.now()}`,
          role: "assistant",
          textSi: "වට්ටෝරුව සහ හඬ උපදෙස් මුල් තත්ත්වයට පත් කරන ලදී.",
          textEn: "Restored original recipe servings, steps, and audio.",
          appliedChangeLabel: "මුල් වට්ටෝරුව · Original",
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "මුල් වට්ටෝරුවට ආපසු යාමේදී දෝෂයක් ඇතිවිය."
      );
    }
  }

  return {
    inputRef,
    messagesEndRef,
    messages,
    inputValue,
    isRecording,
    isThinking,
    errorMessage,
    setInputValue,
    submitQuestion,
    handleFormSubmit,
    handleTextKeyDown,
    handleMicPointerDown,
    handleMicPointerUp,
    handleMicKeyDown,
    cancelRecording,
    cancelPendingRequest,
    handleResetOriginal,
  };
}

export type KitchenAiChatController = ReturnType<typeof useKitchenAiChat>;
