"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type JoinState = { message?: string };

/** Adds the signed-in user to the series of the invitation. */
export async function joinSeries(_previous: JoinState, formData: FormData): Promise<JoinState> {
  const supabase = await createClient();
  const { data: joined, error } = await supabase.rpc("join_series", {
    invitation_token: String(formData.get("invitation_token") ?? ""),
  });

  if (error) {
    console.error("Joining a series failed:", error.code);
    return { message: "L'inscription n'a pas abouti. Réessayez dans un instant." };
  }
  if (!joined) return { message: "Ce lien d'invitation n'est plus valable." };

  redirect("/");
}
