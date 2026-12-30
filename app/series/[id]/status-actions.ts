"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type StatusState = { message?: string };

/**
 * Finishes a series in progress, or reopens a finished one. Row Level Security
 * restricts it to the admin, and a trigger refuses any other status change.
 */
export async function setFinished(
  _previous: StatusState,
  formData: FormData,
): Promise<StatusState> {
  const seriesId = String(formData.get("series_id") ?? "");
  const finished = formData.get("finished") === "true";
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("series")
    .update({ status: finished ? "finished" : "in_progress" })
    .eq("id", seriesId)
    .eq("status", finished ? "in_progress" : "finished")
    .select("id");

  if (error) {
    console.error("Changing a series status failed:", error.code);
    return { message: "L'opération n'a pas abouti. Réessayez dans un instant." };
  }

  revalidatePath(`/series/${seriesId}`);
  return data.length > 0 ? {} : { message: "Le statut avait déjà changé. Vérifiez-le ci-dessus." };
}
