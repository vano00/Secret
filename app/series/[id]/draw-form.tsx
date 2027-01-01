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
        Les {participantCount} participants seront répartis en équipes équilibrées, une par année.
        L&apos;application ne montrera le résultat complet à personne, pas même à vous.
      </p>
      {years.length === 2 && (
        <p>
          <strong>Attention :</strong> avec deux années seulement, chaque participant peut déduire
          l&apos;autre équipe et son année à partir de la sienne.
        </p>
      )}
      <p>
        Le tirage ferme les inscriptions et fige les années. Vous pourrez l&apos;annuler tant que
        personne n&apos;a découvert son équipe.
      </p>
      <label className="checkbox">
        <input type="checkbox" name="confirmed" required />
        <span>
          Les {participantCount} participants et les {years.length} années sont corrects.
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
