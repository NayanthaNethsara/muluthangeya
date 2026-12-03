import { LocalizedIngredient, LocalizedStep } from "./recipe";

export interface UiAction {
  type: "scale_servings" | "show_video_moment" | "update_recipe" | "reset_recipe";
  target_servings?: number | null;
  ingredients?: LocalizedIngredient[] | null;
  steps?: LocalizedStep[] | null;
  ingredients_audio_url?: string | null;
  homeowner_note?: string | null;
  applied_change_label?: string | null;
  applied_changes?: string[] | null;
  is_modified?: boolean | null;
  timestamp_seconds?: number | null;
  label_si?: string | null;
  video_url?: string | null;
}

export interface AskResponse {
  answer_text_si: string;
  answer_audio_url: string;
  answer_text_en?: string | null;
  applied_change_label?: string | null;
  ui_actions: UiAction[];
}

export interface AskKitchenAssistantParams {
  recipeId: string;
  shareToken: string;
  currentStep: number;
  currentServings: number;
  questionText?: string;
  audioBlob?: Blob;
  signal?: AbortSignal;
}

export interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  textSi?: string;
  textEn?: string;
  audioUrl?: string;
  appliedChangeLabel?: string;
  videoMoment?: {
    timestampSeconds: number;
    labelSi: string;
  };
  timestamp: string;
}
