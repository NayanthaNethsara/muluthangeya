"use client";

import { useParams } from "next/navigation";
import { ChefGuideView } from "@/features/chef/components/ChefGuideView";

export default function ChefRecipePage() {
  const params = useParams<{ id: string }>();
  const recipeId = params?.id ?? "";
  return <ChefGuideView recipeId={recipeId} />;
}
