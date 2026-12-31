"use server";

import { createClient } from "@/lib/supabase/server";

export type RevealState = { message?: string; team?: { year: number; teammates: string[] } };

/**
 * Reveals the caller's own team. The database identifies them by their session
 * and returns nothing to anyone else, including the admin.
 */
export async function revealMyTeam(
  _previous: RevealState,
  formData: FormData,
): Promise<RevealState> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("reveal_my_team", { target_series_id: String(formData.get("series_id") ?? "") })
    .maybeSingle();

  if (error) {
    // The code only: never log anything else about the draw.
    console.error("Revealing a team failed:", error.code);
    return { message: "Votre équipe n'a pas pu être affichée. Réessayez dans un instant." };
  }
  if (!data) return { message: "Vous n'avez pas d'équipe dans cette série." };
  return { team: { year: data.year, teammates: data.teammates } };
}
