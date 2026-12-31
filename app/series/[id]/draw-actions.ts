"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type DrawState = { message?: string };

/**
 * Starts the draw. It runs entirely in the database, which checks that the
 * caller is the admin and only answers whether the draw took place.
 */
export async function drawTeams(_previous: DrawState, formData: FormData): Promise<DrawState> {
  if (formData.get("confirmed") !== "on") {
    return { message: "Cochez la case pour confirmer le tirage." };
  }

  const seriesId = String(formData.get("series_id") ?? "");
  const supabase = await createClient();
  const { data: drawn, error } = await supabase.rpc("draw_teams", { target_series_id: seriesId });

  if (error) {
    // The code only: never log anything else about the draw.
    console.error("The draw failed:", error.code);
    return { message: "Le tirage n'a pas abouti. Réessayez dans un instant." };
  }

  revalidatePath(`/series/${seriesId}`);
  return drawn
    ? {}
    : { message: "Le tirage n'est plus possible : la série a changé. Vérifiez-la ci-dessus." };
}
