"use client";

import { useEffect } from "react";
import {
  AlertCircle,
  Check,
  Mic,
  PlayCircle,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AudioPlayer } from "@/components/media/AudioPlayer";
import {
  AI_QUICK_CHIPS,
  KitchenAiChatController,
} from "@/features/chef/hooks/useKitchenAiChat";

interface KitchenAiChatContentProps {
  chat: KitchenAiChatController;
  titleId: string;
  activePlayerId: string | null;
  activeChangeCount: number;
  isResetting: boolean;
  onActivatePlayer: (playerId: string) => void;
  onSeekVideo: (timestampSeconds: number) => void;
  onClose: () => void;
}

export function KitchenAiChatContent({
  chat,
  titleId,
  activePlayerId,
  activeChangeCount,
  isResetting,
  onActivatePlayer,
  onSeekVideo,
  onClose,
}: KitchenAiChatContentProps) {
  const {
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
  } = chat;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isThinking, messagesEndRef]);

  const hasText = inputValue.trim().length > 0;

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 pb-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Chat"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-sm font-bold leading-tight text-foreground sm:text-base"
            >
              Muluthangeya AI ·{" "}
              <span className="font-sinhala font-semibold">
                සූපවේදී සහායක
              </span>
            </h2>
            <p className="truncate text-[11px] text-muted-foreground sm:text-xs">
              Ask questions by voice or text
            </p>
          </div>
        </div>

        {activeChangeCount > 0 && (
          <button
            type="button"
            disabled={isResetting}
            onClick={() => void handleResetOriginal()}
            title="Restore original recipe"
            className="font-sinhala inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{isResetting ? "පත් කරමින්..." : "මුල් පිටපත"}</span>
          </button>
        )}
      </div>

      <div className="thin-scroll min-h-[260px] flex-1 space-y-3.5 overflow-y-auto px-4 py-3 sm:px-5">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                  isUser
                    ? "rounded-br-sm bg-primary text-primary-foreground"
                    : "rounded-bl-sm bg-surface text-foreground"
                }`}
              >
                {msg.appliedChangeLabel && (
                  <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 text-[11px] font-semibold text-success">
                    <Check className="h-3 w-3 shrink-0" />
                    <span className="font-sinhala">
                      {msg.appliedChangeLabel}
                    </span>
                  </div>
                )}

                {msg.textSi && (
                  <p
                    className={`font-sinhala text-[13.5px] leading-[1.68] sm:text-sm ${
                      isUser
                        ? "text-primary-foreground"
                        : "font-medium text-foreground"
                    }`}
                  >
                    {msg.textSi}
                  </p>
                )}

                {msg.textEn && (
                  <p
                    className={
                      msg.textSi
                        ? "mt-1 text-xs leading-relaxed text-muted-foreground"
                        : "text-[13.5px] leading-relaxed sm:text-sm"
                    }
                  >
                    {msg.textEn}
                  </p>
                )}

                {!isUser && msg.audioUrl && (
                  <div className="mt-2.5">
                    <AudioPlayer
                      src={msg.audioUrl}
                      label="පිළිතුර අසන්න"
                      playerId={`qa-${msg.id}`}
                      activePlayerId={activePlayerId}
                      onActivate={onActivatePlayer}
                      autoPlayOnChange
                    />
                  </div>
                )}

                {!isUser && msg.videoMoment && (
                  <button
                    type="button"
                    onClick={() => {
                      onSeekVideo(msg.videoMoment!.timestampSeconds);
                      onClose();
                    }}
                    className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-surface-strong px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                  >
                    <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-sinhala">
                      {msg.videoMoment.labelSi}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {isThinking && (
          <div className="flex items-start">
            <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-sm bg-surface px-4 py-3 text-xs text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-primary motion-safe:animate-ping" />
              <span className="font-sinhala">
                සකස් කරමින් පවතී · Updating...
              </span>
              <button
                type="button"
                onClick={cancelPendingRequest}
                className="font-sinhala ml-1 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                <Square className="h-2.5 w-2.5 fill-current text-destructive" />
                <span>නවත්වන්න · Stop</span>
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-destructive-subtle px-4 py-3 text-xs font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="font-sinhala">{errorMessage}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="shrink-0 px-4 pt-2 pb-4 sm:px-5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <Sparkles className="h-3 w-3 shrink-0 text-success" />
          <span className="font-sinhala">ඉක්මන් ප්‍රශ්න · Quick AI prompts</span>
        </div>
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-2.5">
          {AI_QUICK_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={isThinking}
              onClick={() => void submitQuestion({ text: chip.prompt })}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-elevated px-3 py-1.5 text-xs text-foreground transition-all hover:bg-surface-hover active:scale-95 disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-success" />
              <span className="font-sinhala font-medium">
                {chip.sinhalaLabel}
              </span>
              <span className="text-[11px] text-muted-foreground">
                · {chip.englishLabel}
              </span>
            </button>
          ))}
        </div>

        <form
          onSubmit={handleFormSubmit}
          className="mt-1 flex items-center gap-2 pb-[max(0.2rem,env(safe-area-inset-bottom))]"
        >
          {isRecording ? (
            <>
              <div className="font-sinhala flex min-h-11 flex-1 items-center rounded-xl bg-recording-subtle px-3.5 py-2.5 text-xs font-medium text-recording sm:text-sm">
                අහගෙන ඉන්නවා — නවත්වන්න ඔබන්න
              </div>
              <button
                type="button"
                onClick={cancelRecording}
                aria-label="පටිගත කිරීම අවලංගු කරන්න · Cancel recording"
                title="Cancel recording"
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-surface-elevated text-foreground transition-colors hover:bg-surface-hover"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          ) : (
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onKeyDown={handleTextKeyDown}
              disabled={isThinking}
              autoFocus
              placeholder="මිරිස් අඩු කරන්න / Ask or change..."
              aria-label="Ask or modify recipe"
              className="font-sinhala min-h-11 min-w-0 flex-1 rounded-xl bg-surface-elevated px-3.5 py-2.5 text-base text-foreground placeholder:text-subtle-foreground transition-colors focus:bg-surface-strong focus:outline-none disabled:opacity-60 sm:text-sm"
            />
          )}

          {isThinking ? (
            <button
              type="button"
              onClick={cancelPendingRequest}
              aria-label="පිළිතුර නවත්වන්න · Stop generating"
              title="Stop generating"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-destructive text-destructive-foreground transition-opacity hover:opacity-90"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : hasText && !isRecording ? (
            <button
              type="submit"
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              <Send className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onPointerDown={handleMicPointerDown}
              onPointerUp={handleMicPointerUp}
              onKeyDown={handleMicKeyDown}
              aria-pressed={isRecording}
              aria-label={
                isRecording
                  ? "පටිගත කිරීම නවත්වන්න"
                  : "හඬින් ප්‍රශ්නය අහන්න"
              }
              className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors ${
                isRecording
                  ? "bg-recording text-recording-foreground"
                  : "bg-primary text-primary-foreground hover:bg-primary-hover"
              }`}
            >
              {isRecording ? (
                <Square className="h-4 w-4 fill-current" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
          )}
        </form>
      </div>
    </>
  );
}
