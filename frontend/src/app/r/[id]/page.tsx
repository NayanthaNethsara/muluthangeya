"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ChefGuideView } from "@/features/chef/components/ChefGuideView";

function ChefRecipePageContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const recipeId = params?.id ?? "";
  const shareToken = searchParams.get("token") ?? "";
  return (
    <ChefGuideView key={recipeId} recipeId={recipeId} shareToken={shareToken} />
  );
}

export default function ChefRecipePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background p-6">
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 text-sm text-muted-foreground"
          >
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground" />
            <span lang="si" className="font-sinhala">
              සිංහල පිටුව විවෘත වෙමින් පවතී...
            </span>
          </div>
        </div>
      }
    >
      <ChefRecipePageContent />
    </Suspense>
  );
}
