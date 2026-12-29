"use client";

import { useActionState } from "react";
import { requestSignInLink, type LinkRequestState } from "../auth/actions";

const initialState: LinkRequestState = { status: "idle" };

export function LoginForm() {
  const [state, formAction, pending] = useActionState(requestSignInLink, initialState);

  if (state.status === "sent") {
    return (
      <div className="card" role="status">
        <p>
          Un lien de connexion a été envoyé à <strong>{state.email}</strong>.
        </p>
        <p>Il est valable une heure. Pensez à vérifier vos courriers indésirables.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="card">
      <p>Recevez un lien de connexion par email. Votre compte est créé à la première connexion.</p>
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
