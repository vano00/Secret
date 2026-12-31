"use client";

import { useActionState } from "react";
import { drawTeams, type DrawState } from "./draw-actions";

const initialState: DrawState = {};

type Props = { seriesId: string; participantCount: number; years: number[] };

export function DrawForm({ seriesId, participantCount, years }: Props) {
  const [state, formAction, pending] = useActionState(drawTeams, initialState);

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      <input type="hidden" name="participant_count" value={participantCount} />
      {years.map((year) => (
        <input key={year} type="hidden" name="year" value={year} />
      ))}
      <p>
        Les {participantCount} participants seront répartis en équipes de 3 ou 4, une par année.
        Personne ne verra le résultat complet, pas même vous.
      </p>
      <p>Le tirage est définitif : il ferme les inscriptions et fige les années.</p>
      <label className="checkbox">
        <input type="checkbox" name="confirmed" required />
        <span>
          Les {participantCount} participants et {years.length > 1 ? `les ${years.length} années` : "l'année"}{" "}
          sont corrects.
        </span>
      </label>
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Tirage en cours…" : "Lancer le tirage"}
      </button>
    </form>
  );
}
