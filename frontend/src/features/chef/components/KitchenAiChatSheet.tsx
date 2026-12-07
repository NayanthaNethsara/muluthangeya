"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import { Sparkles } from "lucide-react";
import { KitchenAiChatController } from "@/features/chef/hooks/useKitchenAiChat";
import {
  attachLightDismissFallback,
  closeDialogWithTransition,
} from "@/lib/dialog-utils";
import { KitchenAiChatContent } from "./KitchenAiChatContent";

interface KitchenAiChatSheetProps {
  chat: KitchenAiChatController;
  isOpen: boolean;
  activePlayerId: string | null;
  activeChangeCount: number;
  isResetting: boolean;
  hideFloatingTriggerOnMobile?: boolean;
  onOpenChange: (open: boolean) => void;
  onActivatePlayer: (playerId: string) => void;
  onSeekVideo: (timestampSeconds: number) => void;
}

export function KitchenAiChatSheet({
  chat,
  isOpen,
  activePlayerId,
  activeChangeCount,
  isResetting,
  hideFloatingTriggerOnMobile = false,
  onOpenChange,
  onActivatePlayer,
  onSeekVideo,
}: KitchenAiChatSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const requestClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      onOpenChange(false);
      return;
    }
    void closeDialogWithTransition(dialog).then(() => {
      onOpenChange(false);
    });
  }, [onOpenChange]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      void closeDialogWithTransition(dialog);
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const handleCancel = (event: Event) => {
      event.preventDefault();
      requestClose();
    };

    const handleClose = () => {
      onOpenChange(false);
    };

    const detachFallback = attachLightDismissFallback(dialog, requestClose);
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    return () => {
      detachFallback();
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
    };
  }, [onOpenChange, requestClose]);

  return (
    <>
      {!isOpen && (
        <div
          className={`fixed right-4 bottom-5 z-40 sm:right-6 sm:bottom-6 ${
            hideFloatingTriggerOnMobile ? "hidden lg:block" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => onOpenChange(true)}
            aria-label="Ask Muluthangeya AI or modify recipe"
            className="flex h-11 cursor-pointer items-center gap-2 rounded-full bg-primary pr-4 pl-3.5 text-primary-foreground shadow-lg transition-all hover:bg-primary-hover active:scale-95"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-success-accent" />
            <span className="font-sinhala text-xs font-semibold">
              Ask AI · වෙනස් කරන්න
            </span>
            {activeChangeCount > 0 && (
              <span className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-success text-[10px] font-bold text-success-foreground">
                {activeChangeCount}
              </span>
            )}
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...({ closedby: "any" } as Record<string, string>)}
        className="chat-sheet m-0 mt-auto max-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border-0 bg-background p-0 text-foreground sm:mr-5 sm:mb-5 sm:ml-auto sm:max-h-[76dvh] sm:w-[480px] sm:rounded-3xl lg:mr-6 lg:mb-6 lg:max-h-[82dvh] lg:w-[540px]"
      >
        {isOpen && (
          <KitchenAiChatContent
            chat={chat}
            titleId={titleId}
            activePlayerId={activePlayerId}
            activeChangeCount={activeChangeCount}
            isResetting={isResetting}
            onActivatePlayer={onActivatePlayer}
            onSeekVideo={onSeekVideo}
            onClose={requestClose}
          />
        )}
      </dialog>
    </>
  );
}
