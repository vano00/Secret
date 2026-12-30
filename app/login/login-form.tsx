"use client";

import { useActionState } from "react";
import { requestSignInLink, type LinkRequestState } from "../auth/actions";

const initialState: LinkRequestState = { status: "idle" };

/** With an invitation, also creates the account of a new user. */
export function LoginForm({ invitationToken }: { invitationToken?: string }) {
  const [state, formAction, pending] = useActionState(requestSignInLink, initialState);

  if (state.status === "sent") {
    return (
      <div className="card" role="status">
        <p>
          {invitationToken ? (
            <>
              Un lien de connexion a été envoyé à <strong>{state.email}</strong>.
            </>
          ) : (
            <>
              Si <strong>{state.email}</strong> a un compte, un lien de connexion vient de lui être
              envoyé.
            </>
          )}
        </p>
        <p>Il est valable une heure. Pensez à vérifier vos courriers indésirables.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="card">
      <p>
        {invitationToken
          ? "Saisissez votre adresse email pour recevoir un lien de connexion."
          : "Recevez un lien de connexion par email. Pas encore de compte ? Utilisez le lien d'invitation que vous avez reçu."}
      </p>
      {invitationToken && <input type="hidden" name="invitation_token" value={invitationToken} />}
      <div className="field">
        <label htmlFor="email">Adresse email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          aria-describedby={state.message ? "email-error" : undefined}
        />
      </div>
      {state.message && (
        <p id="email-error" className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Envoi…" : "Recevoir le lien"}
      </button>
    </form>
  );
}
