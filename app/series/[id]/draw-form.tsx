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
        {participantCount > 1
          ? `Les ${participantCount} participants seront répartis en équipes équilibrées, une par année.`
          : "Le seul participant organisera l'unique année."}{" "}
        L&apos;application ne montrera le résultat complet à personne, pas même à vous.
      </p>
      {years.length <= 2 && (
        <p>
          <strong>Attention :</strong>{" "}
          {years.length === 1
            ? "avec une seule année, tout le monde est dans la même équipe. Il n'y a donc pas de secret."
            : "avec deux années seulement, chaque participant peut déduire l'autre équipe et son année à partir de la sienne."}
        </p>
      )}
      <p>Le tirage est définitif : il ferme les inscriptions et fige les années.</p>
      <label className="checkbox">
        <input type="checkbox" name="confirmed" required />
        <span>
          {participantCount > 1 ? `Les ${participantCount} participants` : "Le participant"} et {years.length > 1 ? `les ${years.length} années` : "l'année"}{" "}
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
