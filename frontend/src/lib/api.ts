export type JobStatus =
  | "PENDING"
  | "EXTRACTING_VIDEO"
  | "LOCALIZING_RECIPE"
  | "GENERATING_AUDIO"
  | "COMPLETED"
  | "FAILED";

export type IngredientCategory =
  | "protein"
  | "liquid"
  | "produce"
  | "grain"
  | "fat"
  | "spice"
  | "salt"
  | "other";

export interface JobResponse {
  id: string;
  youtube_url: string;
  status: JobStatus;
  recipe_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface LocalizedIngredient {
  id: string;
  name_si: string;
  original_name_en: string;
  quantity: number | null;
  unit: string;
  display_quantity_si: string;
  category: IngredientCategory;
  is_estimated: boolean;
  substitution_note_si: string | null;
}

export interface LocalizedStep {
  step_number: number;
  written_si: string;
  spoken_script_si: string;
  timestamp_seconds: number;
  audio_url: string;
}

export interface RecipeResponse {
  id: string;
  youtube_url: string;
  youtube_video_id: string;
  title_en: string;
  title_si: string;
  base_servings: number;
  cooking_method: string;
  ingredients: LocalizedIngredient[];
  ingredients_spoken_script_si: string;
  ingredients_audio_url: string;
  steps: LocalizedStep[];
  created_at: string;
}

export interface UiAction {
  type: "scale_servings" | "show_video_moment";
  target_servings?: number | null;
  ingredients?: LocalizedIngredient[] | null;
  timestamp_seconds?: number | null;
  label_si?: string | null;
  video_url?: string | null;
}

export interface AskResponse {
  answer_text_si: string;
  answer_audio_url: string;
  ui_actions: UiAction[];
}

export interface AskKitchenAssistantParams {
  recipeId: string;
  currentStep: number;
  currentServings: number;
  questionText?: string;
  audioBlob?: Blob;
}

const AUTH_TOKEN_KEY = "muluthangeya_auth_token";

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setStoredAuthToken(token: string): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  }
}

export function clearStoredAuthToken(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
  }
}

function getAuthHeaders(): Record<string, string> {
  const token = getStoredAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") ||
    "http://localhost:8000"
  );
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { detail?: string };
    if (payload.detail) {
      return payload.detail;
    }
  } catch {
    return `Request failed with status ${response.status}`;
  }
  return `Request failed with status ${response.status}`;
}

async function handleProtectedResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    clearStoredAuthToken();
    throw new UnauthorizedError(await parseErrorMessage(response));
  }
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as T;
}

export async function loginDemoUser(
  username: string,
  password: string
): Promise<{ access_token: string; username: string }> {
  const response = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  const data = (await response.json()) as {
    access_token: string;
    username: string;
  };
  setStoredAuthToken(data.access_token);
  return data;
}

export async function fetchCurrentUser(): Promise<{ username: string }> {
  const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
    headers: getAuthHeaders(),
    cache: "no-store",
  });
  return handleProtectedResponse<{ username: string }>(response);
}

export async function createRecipeJob(
  youtubeUrl: string,
  forceRefresh = false
): Promise<JobResponse> {
  const response = await fetch(`${getApiBaseUrl()}/jobs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      youtube_url: youtubeUrl,
      force_refresh: forceRefresh,
    }),
  });
  return handleProtectedResponse<JobResponse>(response);
}

export async function fetchJobStatus(jobId: string): Promise<JobResponse> {
  const response = await fetch(
    `${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}`,
    {
      headers: getAuthHeaders(),
      cache: "no-store",
    }
  );
  return handleProtectedResponse<JobResponse>(response);
}

export async function fetchRecipe(recipeId: string): Promise<RecipeResponse> {
  const response = await fetch(
    `${getApiBaseUrl()}/recipes/${encodeURIComponent(recipeId)}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as RecipeResponse;
}

export async function fetchRecentRecipes(limit = 12): Promise<RecipeResponse[]> {
  const response = await fetch(
    `${getApiBaseUrl()}/recipes?limit=${encodeURIComponent(String(limit))}`,
    {
      headers: getAuthHeaders(),
      cache: "no-store",
    }
  );
  return handleProtectedResponse<RecipeResponse[]>(response);
}

export async function deleteRecipe(recipeId: string): Promise<void> {
  const response = await fetch(
    `${getApiBaseUrl()}/recipes/${encodeURIComponent(recipeId)}`,
    {
      method: "DELETE",
      headers: getAuthHeaders(),
    }
  );
  if (response.status === 401) {
    clearStoredAuthToken();
    throw new UnauthorizedError(await parseErrorMessage(response));
  }
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
}

export async function askKitchenAssistant(
  params: AskKitchenAssistantParams
): Promise<AskResponse> {
  const formData = new FormData();
  formData.append("recipe_id", params.recipeId);
  formData.append("current_step", String(params.currentStep));
  formData.append("current_servings", String(params.currentServings));

  if (params.questionText && params.questionText.trim()) {
    formData.append("question_text", params.questionText.trim());
  }
  if (params.audioBlob) {
    const extension = params.audioBlob.type.includes("mp4") ? "mp4" : "webm";
    formData.append("audio", params.audioBlob, `question.${extension}`);
  }

  const response = await fetch(`${getApiBaseUrl()}/ask`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as AskResponse;
}

export function buildWhatsAppShareUrl(titleSi: string, recipeUrl: string): string {
  const message = `${titleSi}\n\nමුළුතැන්ගෙය හරහා සිංහලෙන් හඬින් අසමින් උයන්න:\n${recipeUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function formatTimestamp(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function buildYouTubeTimestampUrl(
  videoId: string,
  timestampSeconds: number
): string {
  const safeSeconds = Math.max(0, Math.floor(timestampSeconds));
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${safeSeconds}s`;
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      if (parsed.pathname === "/watch") {
        videoId = parsed.searchParams.get("v");
      } else {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["shorts", "embed", "live"].includes(parts[0])) {
          videoId = parts[1];
        }
      }
    }
    return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

export function buildYouTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}
