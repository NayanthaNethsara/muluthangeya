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

export type StudioAgentStatus =
  | "idle"
  | "verifying"
  | "verified"
  | "invalid_url"
  | "generating"
  | "failed";

export interface YouTubeVideoMetadata {
  videoId: string;
  originalUrl: string;
  title: string;
  channelName: string;
  channelUrl: string;
  thumbnailUrl: string;
  fallbackThumbnailUrl: string;
  durationEstimate?: string;
}

export interface JobResponse {
  id: string;
  youtube_url: string;
  status: JobStatus;
  recipe_id: string | null;
  share_token?: string | null;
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
  stage_label_si?: string | null;
  written_en?: string | null;
  is_inferred?: boolean;
  has_estimated_params?: boolean;
}

export interface RecipeResponse {
  id: string;
  share_token: string;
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
  channel_name?: string | null;
  summary_si?: string | null;
  homeowner_note?: string | null;
  current_servings?: number | null;
  applied_changes?: string[];
  is_modified?: boolean;
  active_version?: number;
}
