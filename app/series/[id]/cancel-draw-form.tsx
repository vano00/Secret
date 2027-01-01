"use client";

import { useActionState } from "react";
import { cancelDraw, type DrawState } from "./draw-actions";

const initialState: DrawState = {};

/**
 * Always offered while the series is in progress: hiding it once a team has been
 * discovered would tell the admin when that happened.
 */
export function CancelDrawForm({ seriesId }: { seriesId: string }) {
  const [state, formAction, pending] = useActionState(cancelDraw, initialState);

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      <p>
        Une erreur dans les participants ou les années ? Tant que personne n&apos;a découvert son
        équipe, vous pouvez annuler le tirage. La série revient alors en préparation, et son lien
        d&apos;invitation fonctionne à nouveau s&apos;il n&apos;a pas été désactivé.
      </p>
      <label className="checkbox">
        <input type="checkbox" name="confirmed" required />
        <span>Je veux supprimer ce tirage.</span>
      </label>
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button button-secondary" disabled={pending}>
        {pending ? "Annulation en cours…" : "Annuler le tirage"}
      </button>
    </form>
  );
}
