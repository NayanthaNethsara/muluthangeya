import { requestJson } from "@/lib/http-client";
import { AskKitchenAssistantParams, AskResponse } from "@/types";

export async function askKitchenAssistant(
  params: AskKitchenAssistantParams
): Promise<AskResponse> {
  const formData = new FormData();
  formData.append("recipe_id", params.recipeId);
  formData.append("share_token", params.shareToken);
  formData.append("current_step", String(params.currentStep));
  formData.append("current_servings", String(params.currentServings));

  if (params.questionText && params.questionText.trim()) {
    formData.append("question_text", params.questionText.trim());
  }
  if (params.audioBlob) {
    const extension = params.audioBlob.type.includes("mp4") ? "mp4" : "webm";
    formData.append("audio", params.audioBlob, `question.${extension}`);
  }

  return requestJson<AskResponse>("/ask", {
    method: "POST",
    headers: {
      "X-Share-Token": params.shareToken,
    },
    body: formData,
  });
}
