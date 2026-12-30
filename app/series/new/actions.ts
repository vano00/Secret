"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type NewSeriesState = { name?: string; message?: string };

const MAX_LENGTH = 100;

/** Creates a series in preparation. Row Level Security restricts it to the admin. */
export async function createSeries(
  _previous: NewSeriesState,
  formData: FormData,
): Promise<NewSeriesState> {
  const name = String(formData.get("name") ?? "").trim();

  if (!name || [...name].length > MAX_LENGTH) {
    return { name, message: `Saisissez un nom de 1 à ${MAX_LENGTH} caractères.` };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("series").insert({ name }).select("id").single();

  if (error) {
    console.error("Creating a series failed:", error.code);
    return { name, message: "La série n'a pas pu être créée. Réessayez dans un instant." };
  }

  redirect(`/series/${data.id}`);
}
