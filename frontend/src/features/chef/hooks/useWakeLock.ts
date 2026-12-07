"use client";

import { useEffect, useState } from "react";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
}

export function useWakeLock(isEnabled: boolean) {
  const [isLocked, setIsLocked] = useState(false);

  const isSupported =
    typeof navigator !== "undefined" && "wakeLock" in navigator;

  useEffect(() => {
    if (!isEnabled || !isSupported) {
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;
    let isCancelled = false;

    async function requestLock() {
      try {
        const nav = navigator as unknown as NavigatorWithWakeLock;
        const acquired = await nav.wakeLock?.request("screen");
        if (!acquired) {
          return;
        }
        if (isCancelled) {
          void acquired.release().catch(() => {});
          return;
        }
        sentinel = acquired;
        setIsLocked(true);
        acquired.addEventListener?.("release", () => {
          if (!isCancelled) {
            setIsLocked(false);
          }
        });
      } catch {
        if (!isCancelled) {
          setIsLocked(false);
        }
      }
    }

    function handleVisibilityChange() {
      if (
        document.visibilityState === "visible" &&
        (!sentinel || sentinel.released)
      ) {
        void requestLock();
      }
    }

    void requestLock();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isCancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [isEnabled, isSupported]);

  return {
    isSupported,
    isActive: isEnabled && isSupported && isLocked,
  };
}
