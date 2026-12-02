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

export async function createRecipeJob(youtubeUrl: string): Promise<JobResponse> {
  const response = await fetch(`${getApiBaseUrl()}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ youtube_url: youtubeUrl }),
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as JobResponse;
}

export async function fetchJobStatus(jobId: string): Promise<JobResponse> {
  const response = await fetch(`${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as JobResponse;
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
