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
  // What the admin saw: the database refuses the draw if it has changed since.
  const participantCount = Number(formData.get("participant_count"));
  const years = formData.getAll("year").map(Number);
  const supabase = await createClient();
  const { data: drawn, error } = await supabase.rpc("draw_teams", {
    target_series_id: seriesId,
    confirmed_participant_count: participantCount,
    confirmed_years: years,
  });

  if (error) {
    // The code only: never log anything else about the draw.
    console.error("The draw failed:", error.code);
    return { message: "Le tirage n'a pas abouti. Réessayez dans un instant." };
  }

  revalidatePath(`/series/${seriesId}`);
  return drawn
    ? {}
    : { message: "Le tirage n'a pas eu lieu : la série a changé. Vérifiez-la ci-dessus, puis confirmez à nouveau." };
}

/**
 * Deletes the draw and brings the series back to preparation. The database checks
 * that the caller is the admin and that nobody has discovered their team.
 */
export async function cancelDraw(_previous: DrawState, formData: FormData): Promise<DrawState> {
  if (formData.get("confirmed") !== "on") {
    return { message: "Cochez la case pour confirmer l'annulation." };
  }

  const seriesId = String(formData.get("series_id") ?? "");
  const supabase = await createClient();
  const { data: cancelled, error } = await supabase.rpc("cancel_draw", {
    target_series_id: seriesId,
  });

  if (error) {
    // The code only: never log anything else about the draw.
    console.error("Cancelling the draw failed:", error.code);
    return { message: "L'annulation n'a pas abouti. Réessayez dans un instant." };
  }

  revalidatePath(`/series/${seriesId}`);
  return cancelled
    ? {}
    : { message: "Le tirage n'a pas été annulé : une équipe a déjà été découverte, ou la série a changé." };
}
