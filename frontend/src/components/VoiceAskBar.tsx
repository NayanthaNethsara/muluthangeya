"use client";

import { FormEvent, KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import {
  AskResponse,
  LocalizedIngredient,
  askKitchenAssistant,
} from "@/lib/api";
import { AudioPlayer } from "./AudioPlayer";
import { AlertIcon, MicIcon, SendIcon, StopIcon, VideoIcon } from "./Icons";

interface VoiceAskBarProps {
  recipeId: string;
  currentStep: number;
  currentServings: number;
  activePlayerId: string | null;
  onActivatePlayer: (playerId: string) => void;
  onScaleServings: (
    targetServings: number,
    ingredients: LocalizedIngredient[]
  ) => void;
}

function resolveSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
  ];
  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return mimeType;
    }
  }
  return "";
}

export function VoiceAskBar({
  recipeId,
  currentStep,
  currentServings,
  activePlayerId,
  onActivatePlayer,
  onScaleServings,
}: VoiceAskBarProps) {
  const inputId = useId();
  const [questionText, setQuestionText] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestReply, setLatestReply] = useState<AskResponse | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const pressStartTimeRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function submitQuestion(params: {
    text?: string;
    audioBlob?: Blob;
  }) {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const reply = await askKitchenAssistant({
        recipeId,
        currentStep,
        currentServings,
        questionText: params.text,
        audioBlob: params.audioBlob,
      });
      setLatestReply(reply);

      for (const action of reply.ui_actions) {
        if (
          action.type === "scale_servings" &&
          action.target_servings &&
          action.ingredients
        ) {
          onScaleServings(action.target_servings, action.ingredients);
        }
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "ප්‍රශ්නය යැවීමේදී දෝෂයක් ඇතිවිය. නැවත උත්සාහ කරන්න."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function startRecording() {
    if (isSubmitting || isRecording) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorMessage("මෙම බ්‍රව්සරයේ හඬ පටිගත කිරීමට සහාය නොදක්වයි. කරුණාකර පහතින් ටයිප් කරන්න.");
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
        const audioBlob = new Blob(chunksRef.current, { type: recordedType });
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setIsRecording(false);
        if (audioBlob.size > 0) {
          void submitQuestion({ audioBlob });
        }
      };

      recorderRef.current = recorder;
      pressStartTimeRef.current = Date.now();
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMessage("මයික්‍රෆෝනය සඳහා අවසර ලැබුණේ නැත. පහතින් ප්‍රශ්නය ටයිප් කර අසන්න.");
      setIsRecording(false);
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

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

  function handleTextSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = questionText.trim();
    if (!trimmed || isSubmitting) {
      return;
    }
    setQuestionText("");
    void submitQuestion({ text: trimmed });
  }

  function handleTextKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  }

  const videoAction = latestReply?.ui_actions.find(
    (action) => action.type === "show_video_moment" && action.video_url
  );

  return (
    <aside
      aria-label="මුළුතැන්ගෙය හඬ සහායක"
      className="sticky bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-3">
        {(latestReply || errorMessage) && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl border p-3.5 ${
              errorMessage
                ? "border-destructive bg-destructive-subtle text-destructive"
                : "border-border bg-surface-elevated text-foreground"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              {errorMessage ? (
                <div className="flex items-start gap-2 text-sm font-medium">
                  <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
                  <p>{errorMessage}</p>
                </div>
              ) : (
                latestReply && (
                  <div className="flex w-full flex-col gap-3">
                    <p className="text-base leading-relaxed text-foreground">
                      {latestReply.answer_text_si}
                    </p>
                    <AudioPlayer
                      src={latestReply.answer_audio_url}
                      label="පිළිතුර අසන්න"
                      playerId="qa-reply"
                      activePlayerId={activePlayerId}
                      onActivate={onActivatePlayer}
                      autoPlayOnChange
                      compact
                    />
                    {videoAction && videoAction.video_url && (
                      <a
                        href={videoAction.video_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-reference bg-reference-subtle px-4 py-2 text-sm font-semibold text-reference hover:opacity-90"
                      >
                        <VideoIcon className="h-4 w-4 shrink-0" />
                        <span>
                          {videoAction.label_si || "වීඩියෝවේ මෙම කොටස බලන්න"}
                        </span>
                      </a>
                    )}
                  </div>
                )
              )}

              <button
                type="button"
                onClick={() => {
                  setLatestReply(null);
                  setErrorMessage(null);
                }}
                aria-label="පිළිතුර වසන්න"
                className="shrink-0 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                වසන්න
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onPointerDown={handleMicPointerDown}
            onPointerUp={handleMicPointerUp}
            onKeyDown={handleMicKeyDown}
            disabled={isSubmitting}
            aria-pressed={isRecording}
            className={`inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl px-5 py-3 text-base font-bold transition-colors disabled:opacity-60 ${
              isRecording
                ? "bg-recording text-recording-foreground"
                : "bg-primary text-primary-foreground hover:opacity-95"
            }`}
          >
            {isRecording ? (
              <StopIcon className="h-6 w-6 shrink-0" />
            ) : (
              <MicIcon className="h-6 w-6 shrink-0" />
            )}
            <span>
              {isSubmitting
                ? "පිළිතුර සකසමින් පවතී..."
                : isRecording
                ? "අහගෙන ඉන්නවා — නවත්වන්න ඔබන්න"
                : "ඔබාගෙන ප්‍රශ්නය අහන්න"}
            </span>
          </button>

          <form onSubmit={handleTextSubmit} className="flex items-center gap-2">
            <label htmlFor={inputId} className="visually-hidden">
              ප්‍රශ්නය ටයිප් කරන්න
            </label>
            <input
              id={inputId}
              name="question_text"
              type="text"
              value={questionText}
              onChange={(event) => setQuestionText(event.target.value)}
              onKeyDown={handleTextKeyDown}
              placeholder="හෝ මෙතනින් ප්‍රශ්නය ටයිප් කරන්න..."
              enterKeyHint="send"
              disabled={isSubmitting || isRecording}
              className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-foreground placeholder:text-muted-foreground disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isSubmitting || isRecording || !questionText.trim()}
              aria-label="ප්‍රශ්නය යවන්න"
              className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 text-foreground hover:bg-muted disabled:opacity-50"
            >
              <SendIcon className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
