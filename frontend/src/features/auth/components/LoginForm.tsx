"use client";

import { FormEvent, useId, useState } from "react";
import { AlertCircle } from "lucide-react";
import { loginDemoUser } from "@/services/auth.service";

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
    <div className="flex min-h-dvh flex-col justify-between bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 pt-5 pb-2 sm:px-6">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold tracking-tight text-foreground">
            Muluthangeya
          </span>
          <span className="font-sinhala text-xs font-medium text-muted-foreground">
            · මුළුතැන්ගෙය
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <section
          aria-labelledby="login-heading"
          className="rounded-2xl bg-surface p-6 sm:p-7"
        >
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Kitchen Studio
            </p>
            <h1
              id="login-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-foreground"
            >
              Sign in to Muluthangeya
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Create and manage Sinhala kitchen guides. Shared chef links remain
              public without login.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={usernameId}
                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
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
                className="min-h-11 rounded-xl bg-surface-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground transition-colors focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={passwordId}
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Password
                </label>
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                  className="cursor-pointer rounded-lg bg-surface-elevated px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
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
                className="min-h-11 rounded-xl bg-surface-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground transition-colors focus:outline-none"
              />
            </div>

            {errorMessage && (
              <p
                id={errorId}
                role="alert"
                className="flex items-center gap-2 rounded-xl bg-destructive-subtle px-3.5 py-2.5 text-xs font-medium text-destructive"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-all hover:bg-primary-hover active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
            >
              {isSubmitting ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <div className="mt-5 rounded-xl bg-surface-card px-3.5 py-2.5 text-xs text-muted-foreground">
            Demo credentials:{" "}
            <span className="font-semibold text-foreground">admin</span> /{" "}
            <span className="font-semibold text-foreground">muluthangeya123</span>
          </div>
        </section>
      </main>

      <footer className="mx-auto w-full max-w-3xl px-4 pt-2 pb-5 sm:px-6" />
    </div>
  );
}
