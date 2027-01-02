"use server";

import { createClient } from "@/lib/supabase/server";

/** `body` is what to put back in the field after a failure. */
export type SendState = { body?: string; message?: string };

const MAX_LENGTH = 2000;

/** Sends a message to the caller's own team, which the database finds from the session. */
export async function sendMessage(_previous: SendState, formData: FormData): Promise<SendState> {
  // Browsers send line breaks as two characters.
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();

  // Counts characters like PostgreSQL does, not UTF-16 units.
  if (!body || [...body].length > MAX_LENGTH) {
    return { body, message: `Saisissez un message de 1 à ${MAX_LENGTH} caractères.` };
  }

  const supabase = await createClient();
  const { data: sent, error } = await supabase.rpc("send_team_message", {
    target_series_id: String(formData.get("series_id") ?? ""),
    body,
  });

  if (error) {
    // The code only: never log anything else about a team.
    console.error("Sending a team message failed:", error.code);
    return { body, message: "Le message n'a pas été envoyé. Réessayez dans un instant." };
  }
  return sent
    ? {}
    : { body, message: "Le message n'a pas été envoyé : la série est terminée, le salon est fermé." };
}
