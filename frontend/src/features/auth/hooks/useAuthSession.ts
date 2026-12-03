"use client";

import { useCallback, useEffect, useState } from "react";
import { clearStoredAuthToken, getStoredAuthToken } from "@/lib/auth-storage";
import { fetchCurrentUser } from "@/services/auth.service";

export function useAuthSession() {
  const [authenticatedUser, setAuthenticatedUser] = useState<string | null>(
    null
  );
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    async function verifySession() {
      if (!getStoredAuthToken()) {
        await Promise.resolve();
        if (!isCancelled) {
          setIsCheckingAuth(false);
        }
        return;
      }

      try {
        const user = await fetchCurrentUser();
        if (!isCancelled) {
          setAuthenticatedUser(user.username);
        }
      } catch {
        clearStoredAuthToken();
        if (!isCancelled) {
          setAuthenticatedUser(null);
        }
      } finally {
        if (!isCancelled) {
          setIsCheckingAuth(false);
        }
      }
    }

    void verifySession();
    return () => {
      isCancelled = true;
    };
  }, []);

  const handleLoginSuccess = useCallback((username: string) => {
    setAuthenticatedUser(username);
  }, []);

  const handleSignOut = useCallback(() => {
    clearStoredAuthToken();
    setAuthenticatedUser(null);
  }, []);

  const handleSessionExpired = useCallback(() => {
    setAuthenticatedUser(null);
  }, []);

  return {
    authenticatedUser,
    isCheckingAuth,
    handleLoginSuccess,
    handleSignOut,
    handleSessionExpired,
  };
}
