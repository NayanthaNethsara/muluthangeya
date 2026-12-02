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
  onSeekVideo?: (timestampSeconds: number) => void;
  className?: string;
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

export function VoiceAskBar({
  recipeId,
  currentStep,
  currentServings,
  activePlayerId,
  onActivatePlayer,
  onScaleServings,
  onSeekVideo,
  className = "",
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

  async function submitQuestion(params: { text?: string; audioBlob?: Blob }) {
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

  const hasText = questionText.trim().length > 0;
  const videoAction = latestReply?.ui_actions.find(
    (action) =>
      action.type === "show_video_moment" &&
      typeof action.timestamp_seconds === "number"
  );

  return (
    <aside aria-label="මුළුතැන්ගෙය හඬ සහායක" className={className}>
      <div className="flex flex-col gap-2">
        {(latestReply || errorMessage) && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border p-4 ${
              errorMessage
                ? "border-destructive/30 bg-destructive-subtle text-destructive"
                : "border-border bg-surface text-foreground"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              {errorMessage ? (
                <div className="flex items-start gap-2.5 text-sm font-medium">
                  <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
                  <p>{errorMessage}</p>
                </div>
              ) : (
                latestReply && (
                  <div className="flex w-full flex-col gap-2.5">
                    <p className="text-sm leading-relaxed text-foreground sm:text-base">
                      {latestReply.answer_text_si}
                    </p>
                    <AudioPlayer
                      src={latestReply.answer_audio_url}
                      label="පිළිතුර අසන්න"
                      playerId="qa-reply"
                      activePlayerId={activePlayerId}
                      onActivate={onActivatePlayer}
                      autoPlayOnChange
                      variant="compact"
                    />
                    {videoAction &&
                      typeof videoAction.timestamp_seconds === "number" && (
                        <button
                          type="button"
                          onClick={() =>
                            onSeekVideo?.(videoAction.timestamp_seconds ?? 0)
                          }
                          className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg bg-reference-subtle px-3.5 py-1.5 text-xs font-medium text-reference hover:opacity-90 sm:text-sm"
                        >
                          <VideoIcon className="h-4 w-4 shrink-0" />
                          <span>
                            {videoAction.label_si || "වීඩියෝවේ මෙම කොටස බලන්න"}
                          </span>
                        </button>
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
                className="shrink-0 rounded-md border border-border bg-surface-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                වසන්න
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={handleTextSubmit}
          className="flex items-center gap-2 rounded-xl border border-border bg-surface p-1.5"
        >
          <label htmlFor={inputId} className="visually-hidden">
            ප්‍රශ්නය ටයිප් කරන්න
          </label>

          {isRecording ? (
            <div className="flex min-h-10 flex-1 items-center rounded-lg border border-recording bg-recording-subtle px-3 text-xs font-medium text-recording sm:text-sm">
              අහගෙන ඉන්නවා — නවත්වන්න ඔබන්න
            </div>
          ) : (
            <input
              id={inputId}
              name="question_text"
              type="text"
              value={questionText}
              onChange={(event) => setQuestionText(event.target.value)}
              onKeyDown={handleTextKeyDown}
              placeholder={
                isSubmitting ? "පිළිතුර සකසමින්..." : "ප්‍රශ්නයක් අහන්න..."
              }
              enterKeyHint="send"
              disabled={isSubmitting}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60"
            />
          )}

          {hasText && !isRecording ? (
            <button
              type="submit"
              disabled={isSubmitting}
              aria-label="ප්‍රශ්නය යවන්න"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <SendIcon className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onPointerDown={handleMicPointerDown}
              onPointerUp={handleMicPointerUp}
              onKeyDown={handleMicKeyDown}
              disabled={isSubmitting}
              aria-pressed={isRecording}
              aria-label={
                isRecording ? "පටිගත කිරීම නවත්වන්න" : "හඬින් ප්‍රශ්නය අහන්න"
              }
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg disabled:opacity-50 ${
                isRecording
                  ? "bg-recording text-recording-foreground"
                  : "bg-primary text-primary-foreground hover:opacity-90"
              }`}
            >
              {isRecording ? (
                <StopIcon className="h-5 w-5" />
              ) : (
                <MicIcon className="h-5 w-5" />
              )}
            </button>
          )}
        </form>
      </div>
    </aside>
  );
}
