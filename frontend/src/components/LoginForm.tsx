"use client";

import { FormEvent, useId, useState } from "react";
import { loginDemoUser } from "@/lib/api";
import { AlertIcon } from "./Icons";

interface LoginFormProps {
  onLoginSuccess: (username: string) => void;
}

export function LoginForm({ onLoginSuccess }: LoginFormProps) {
  const usernameId = useId();
  const passwordId = useId();
  const errorId = useId();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanedUsername = username.trim();
    if (!cleanedUsername || !password) {
      setErrorMessage("Please enter both username and password.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const result = await loginDemoUser(cleanedUsername, password);
      onLoginSuccess(result.username);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Invalid username or password."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2.5 px-4 sm:px-6">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground">
            M
          </span>
          <span className="text-base font-medium tracking-tight text-foreground">
            Muluthangeya
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <section
          aria-labelledby="login-heading"
          className="rounded-xl border border-border bg-surface p-7"
        >
          <div className="mb-5 border-b border-border pb-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Kitchen Studio
            </p>
            <h1
              id="login-heading"
              className="mt-1 text-2xl font-normal tracking-tight text-foreground"
            >
              Sign in to Muluthangeya
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Create and manage Sinhala kitchen guides. Shared chef links remain
              public without login.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={usernameId}
                className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
              >
                Username
              </label>
              <input
                id={usernameId}
                name="username"
                type="text"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                aria-invalid={errorMessage ? "true" : undefined}
                aria-describedby={errorMessage ? errorId : undefined}
                className="min-h-11 rounded-lg border border-border bg-surface-card px-3.5 py-2 text-sm text-foreground"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={passwordId}
                  className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
                >
                  Password
                </label>
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                  className="rounded-md border border-border bg-surface-card px-2 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id={passwordId}
                name="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
                autoComplete="current-password"
                required
                aria-invalid={errorMessage ? "true" : undefined}
                aria-describedby={errorMessage ? errorId : undefined}
                className="min-h-11 rounded-lg border border-border bg-surface-card px-3.5 py-2 text-sm text-foreground"
              />
            </div>

            {errorMessage && (
              <p
                id={errorId}
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive-subtle px-3 py-2 text-sm font-medium text-destructive"
              >
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              {isSubmitting ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <div className="mt-5 rounded-lg border border-border bg-surface-card px-3.5 py-2.5 text-xs text-muted-foreground">
            Demo credentials: <span className="font-medium text-foreground">admin</span> /{" "}
            <span className="font-medium text-foreground">muluthangeya123</span>
          </div>
        </section>
      </main>
    </div>
  );
}
