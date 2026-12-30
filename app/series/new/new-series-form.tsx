"use client";

import { useActionState } from "react";
import { createSeries, type NewSeriesState } from "./actions";

const initialState: NewSeriesState = {};

export function NewSeriesForm() {
  const [state, formAction, pending] = useActionState(createSeries, initialState);

  return (
    <form action={formAction} className="card">
      <div className="field">
        <label htmlFor="name">Nom de la série</label>
        <input
          id="name"
          name="name"
          required
          maxLength={100}
          defaultValue={state.name}
          aria-describedby={state.message ? "name-error" : undefined}
        />
      </div>
      {state.message && (
        <p id="name-error" className="error" role="alert">
          {state.message}
        </p>
      )}
      <p>Vous ajouterez les années à l&apos;étape suivante.</p>
      <button className="button" disabled={pending}>
        {pending ? "Création…" : "Créer la série"}
      </button>
    </form>
  );
}
