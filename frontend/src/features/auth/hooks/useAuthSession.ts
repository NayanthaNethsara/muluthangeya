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
    if (!getStoredAuthToken()) {
      setIsCheckingAuth(false);
      return;
    }

    fetchCurrentUser()
      .then((user) => {
        setAuthenticatedUser(user.username);
      })
      .catch(() => {
        clearStoredAuthToken();
        setAuthenticatedUser(null);
      })
      .finally(() => {
        setIsCheckingAuth(false);
      });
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
