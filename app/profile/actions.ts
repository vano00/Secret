"use server";

import { redirect } from "next/navigation";
import { isTemporaryAuthError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

export type ProfileState = { firstName?: string; message?: string };

const MAX_LENGTH = 50;
const SAVE_FAILED = "L'enregistrement n'a pas abouti. Réessayez dans un instant.";

/** Saves the first name of the signed-in user, then goes to the home page. */
export async function updateProfile(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const firstName = String(formData.get("first_name") ?? "").trim();

  // Counts characters like PostgreSQL does, not UTF-16 units.
  if (!firstName || [...firstName].length > MAX_LENGTH) {
    return { firstName, message: `Saisissez un prénom de 1 à ${MAX_LENGTH} caractères.` };
  }

  const supabase = await createClient();
  const { data: session, error: sessionError } = await supabase.auth.getClaims();
  if (sessionError && isTemporaryAuthError(sessionError)) return { firstName, message: SAVE_FAILED };
  if (!session) redirect("/login");

  // Row Level Security also restricts the update to the user's own profile.
  const { data, error } = await supabase
    .from("profiles")
    .update({ first_name: firstName })
    .eq("id", session.claims.sub)
    .select("id");

  if (error || data.length === 0) {
    console.error("Updating a profile failed:", error?.code ?? "no row");
    return { firstName, message: SAVE_FAILED };
  }

  redirect("/");
}
