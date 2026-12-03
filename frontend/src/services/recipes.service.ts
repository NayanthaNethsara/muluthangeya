import { getAuthHeaders } from "@/lib/auth-storage";
import { requestJson, requestNoContent } from "@/lib/http-client";
import { RecipeResponse } from "@/types";

export async function fetchRecentRecipes(
  limit = 12
): Promise<RecipeResponse[]> {
  return requestJson<RecipeResponse[]>(
    `/recipes?limit=${encodeURIComponent(String(limit))}`,
    { cache: "no-store" },
    { protected: true }
  );
}

export async function fetchRecipe(
  recipeId: string,
  shareToken: string
): Promise<RecipeResponse> {
  return requestJson<RecipeResponse>(
    `/recipes/${encodeURIComponent(recipeId)}`,
    {
      cache: "no-store",
      headers: {
        ...getAuthHeaders(),
        "X-Share-Token": shareToken,
      },
    }
  );
}

export async function resetRecipeToDefault(
  recipeId: string,
  shareToken: string
): Promise<RecipeResponse> {
  return requestJson<RecipeResponse>(
    `/recipes/${encodeURIComponent(recipeId)}/reset`,
    {
      method: "POST",
      headers: {
        ...getAuthHeaders(),
        "X-Share-Token": shareToken,
      },
    }
  );
}

export async function deleteRecipe(recipeId: string): Promise<void> {
  await requestNoContent(
    `/recipes/${encodeURIComponent(recipeId)}`,
    { method: "DELETE" },
    { protected: true }
  );
}
