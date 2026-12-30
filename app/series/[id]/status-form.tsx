"use client";

import { useActionState } from "react";
import { setFinished, type StatusState } from "./status-actions";

const initialState: StatusState = {};

export function StatusForm({ seriesId, finished }: { seriesId: string; finished: boolean }) {
  const [state, formAction, pending] = useActionState(setFinished, initialState);

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      <input type="hidden" name="finished" value={String(!finished)} />
      <p>
        {finished
          ? "La série est terminée. Vous pouvez la rouvrir en cas d'erreur."
          : "Terminez la série une fois le dernier week-end passé."}
      </p>
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button button-secondary" disabled={pending}>
        {finished ? "Rouvrir la série" : "Terminer la série"}
      </button>
    </form>
  );
}
