"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isTemporaryAuthError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

export type LinkRequestState = {
  status: "idle" | "sent" | "error";
  email?: string;
  message?: string;
};

export type ConfirmState = {
  status: "idle" | "invalid" | "retry";
  message?: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_CODES = ["over_email_send_rate_limit", "over_request_rate_limit"];

/** Emails a sign-in link. The account is created on the first request. */
export async function requestSignInLink(
  _previous: LinkRequestState,
  formData: FormData,
): Promise<LinkRequestState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();

  if (!EMAIL_PATTERN.test(email)) {
    return { status: "error", email, message: "Saisissez une adresse email valide." };
  }

  const sendFailed = "L'email n'a pas pu être envoyé. Réessayez plus tard.";

  // Without it the link would be broken, so send nothing.
  const origin = (await headers()).get("origin");
  if (!origin) {
    console.error("Sign-in link request failed: missing Origin header");
    return { status: "error", email, message: sendFailed };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // Supabase only accepts the addresses of its redirect allow list.
    options: { emailRedirectTo: `${origin}/auth/confirm` },
  });

  if (error) {
    // Never log the email address.
    console.error("Sign-in link request failed:", error.code);
    return {
      status: "error",
      email,
      message: RATE_LIMIT_CODES.includes(error.code ?? "")
        ? "Trop de demandes. Patientez quelques minutes avant de réessayer."
        : sendFailed,
    };
  }

  return { status: "sent", email };
}

/** Exchanges the single-use token of the email for a session. */
export async function confirmSignIn(
  _previous: ConfirmState,
  formData: FormData,
): Promise<ConfirmState> {
  const tokenHash = String(formData.get("token_hash") ?? "");
  const invalidLink: ConfirmState = {
    status: "invalid",
    message: "Ce lien a expiré ou a déjà été utilisé.",
  };

  if (!tokenHash) return invalidLink;

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });

  if (error) {
    console.error("Sign-in confirmation failed:", error.code ?? error.status);
    // The token is still valid: let the user try the same link again.
    if (isTemporaryAuthError(error)) {
      return {
        status: "retry",
        message: "La connexion n'a pas abouti. Patientez un instant, puis réessayez.",
      };
    }
    return invalidLink;
  }

  redirect("/");
}

/** Signs out of the current device only. */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
