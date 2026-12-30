"use client";

import { useActionState } from "react";
import { updateProfile, type ProfileState } from "./actions";

export function ProfileForm({ firstName, email }: { firstName: string | null; email: string }) {
  const initialState: ProfileState = { firstName: firstName ?? "" };
  const [state, formAction, pending] = useActionState(updateProfile, initialState);

  return (
    <form action={formAction} className="card">
      <div className="field">
        <label htmlFor="first-name">Prénom</label>
        <input
          id="first-name"
          name="first_name"
          autoComplete="given-name"
          required
          maxLength={50}
          defaultValue={state.firstName}
          aria-describedby={state.message ? "first-name-error" : undefined}
        />
      </div>
      <p>
        Adresse email : <strong>{email}</strong>
      </p>
      {state.message && (
        <p id="first-name-error" className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer"}
      </button>
    </form>
  );
}
