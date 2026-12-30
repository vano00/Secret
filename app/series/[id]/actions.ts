"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type InvitationState = { message?: string };

const FAILED = { message: "L'opération n'a pas abouti. Réessayez dans un instant." };

// Row Level Security restricts both actions to the admin.

export async function createInvitation(
  _previous: InvitationState,
  formData: FormData,
): Promise<InvitationState> {
  const seriesId = String(formData.get("series_id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("series_invitations").insert({ series_id: seriesId });

  // 23505: the link already exists, created from another tab.
  if (error && error.code !== "23505") {
    console.error("Creating an invitation failed:", error.code);
    return FAILED;
  }
  revalidatePath(`/series/${seriesId}`);
  return {};
}

export async function disableInvitation(
  _previous: InvitationState,
  formData: FormData,
): Promise<InvitationState> {
  const seriesId = String(formData.get("series_id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("series_invitations").delete().eq("series_id", seriesId);

  if (error) {
    console.error("Disabling an invitation failed:", error.code);
    return FAILED;
  }
  revalidatePath(`/series/${seriesId}`);
  return {};
}
