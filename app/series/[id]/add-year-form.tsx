"use client";

import { useActionState } from "react";
import { addYear, type YearState } from "./weekend-actions";

const initialState: YearState = {};

export function AddYearForm({ seriesId, nextYear }: { seriesId: string; nextYear: number }) {
  const [state, formAction, pending] = useActionState(addYear, initialState);

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      <div className="field">
        <label htmlFor="year">Année à ajouter</label>
        <input
          id="year"
          name="year"
          type="number"
          inputMode="numeric"
          min={2000}
          max={2100}
          required
          defaultValue={nextYear}
          aria-describedby={state.message ? "year-error" : undefined}
        />
      </div>
      {state.message && (
        <p id="year-error" className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        Ajouter l&apos;année
      </button>
    </form>
  );
}
