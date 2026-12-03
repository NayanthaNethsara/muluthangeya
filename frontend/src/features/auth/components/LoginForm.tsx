"use client";

import { FormEvent, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ChefHat,
  Eye,
  EyeOff,
  Lock,
  PlayCircle,
  Sparkles,
  User,
  Volume2,
} from "lucide-react";
import { MuluthangeyaLogo } from "@/components/brand/MuluthangeyaLogo";
import { loginDemoUser } from "@/services/auth.service";

interface LoginFormProps {
  onLoginSuccess: (username: string) => void;
}

const LOGIN_USERNAME_ID = "login-username";
const LOGIN_PASSWORD_ID = "login-password";
const LOGIN_ERROR_ID = "login-error";

export function LoginForm({ onLoginSuccess }: LoginFormProps) {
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
    <div className="studio-backdrop relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div
        aria-hidden="true"
        className="login-dot-pattern pointer-events-none absolute inset-0"
      />

      <svg
        aria-hidden="true"
        viewBox="0 0 180 180"
        fill="none"
        className="pointer-events-none absolute -top-10 -left-10 h-56 w-56 text-success opacity-[0.06] sm:h-72 sm:w-72"
      >
        <path
          d="M28 152C32 96 68 48 144 26C136 96 92 142 28 152Z"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <path
          d="M28 152C68 112 104 72 144 26M64 114C62 92 70 74 86 60M92 86C106 88 122 80 134 66"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <svg
        aria-hidden="true"
        viewBox="0 0 180 180"
        fill="none"
        className="pointer-events-none absolute -right-10 -bottom-10 h-56 w-56 rotate-180 text-warning opacity-[0.06] sm:h-72 sm:w-72"
      >
        <path
          d="M28 152C32 96 68 48 144 26C136 96 92 142 28 152Z"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <path
          d="M28 152C68 112 104 72 144 26M64 114C62 92 70 74 86 60M92 86C106 88 122 80 134 66"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <main className="relative z-10 flex w-full max-w-[420px] flex-col items-center">
        <div className="flex flex-col items-center text-center">
          <MuluthangeyaLogo className="mx-auto h-20 w-auto sm:h-24" />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-card/90 px-3 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground shadow-xs">
            <ChefHat className="h-3.5 w-3.5 text-success" />
            <span>Sinhala Kitchen Studio</span>
          </span>
        </div>

        <section
          aria-labelledby="login-heading"
          className="card-elevated mt-5 w-full rounded-3xl p-6 sm:p-8"
        >
          <div className="text-center">
            <h1
              id="login-heading"
              className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
            >
              Sign in to Muluthangeya
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Access the studio to convert YouTube cooking videos into Sinhala
              guides with voice playback.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="mt-6 flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={LOGIN_USERNAME_ID}
                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Username
              </label>
              <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-border-strong/70 bg-background/60 px-3.5 transition-colors focus-within:border-primary focus-within:bg-surface-card focus-within:ring-2 focus-within:ring-primary/20">
                <User className="h-4 w-4 shrink-0 text-subtle-foreground" />
                <input
                  id={LOGIN_USERNAME_ID}
                  name="username"
                  type="text"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (errorMessage) {
                      setErrorMessage(null);
                    }
                  }}
                  placeholder="Enter username"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  aria-invalid={errorMessage ? "true" : undefined}
                  aria-describedby={errorMessage ? LOGIN_ERROR_ID : undefined}
                  className="w-full bg-transparent py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={LOGIN_PASSWORD_ID}
                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Password
              </label>
              <div className="flex min-h-11 items-center gap-2.5 rounded-xl border border-border-strong/70 bg-background/60 pr-2 pl-3.5 transition-colors focus-within:border-primary focus-within:bg-surface-card focus-within:ring-2 focus-within:ring-primary/20">
                <Lock className="h-4 w-4 shrink-0 text-subtle-foreground" />
                <input
                  id={LOGIN_PASSWORD_ID}
                  name="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errorMessage) {
                      setErrorMessage(null);
                    }
                  }}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  aria-invalid={errorMessage ? "true" : undefined}
                  aria-describedby={errorMessage ? LOGIN_ERROR_ID : undefined}
                  className="w-full bg-transparent py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p
                id={LOGIN_ERROR_ID}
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
              className="mt-1 inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary-hover hover:shadow active:scale-[0.985] disabled:cursor-wait disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </section>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <PlayCircle className="h-3.5 w-3.5 text-destructive" />
            <span>YouTube to Sinhala</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5 text-success" />
            <span>Step Voice Audio</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-warning" />
            <span>AI Kitchen Helper</span>
          </span>
        </div>
      </main>
    </div>
  );
}
