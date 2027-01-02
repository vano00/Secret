"use client";

import Link from "next/link";
import { useActionState } from "react";
import { revealMyTeam, type RevealState } from "./reveal-actions";

const initialState: RevealState = {};
const names = new Intl.ListFormat("fr", { type: "conjunction" });

/** The team is only kept in memory: reloading the page hides it again. */
export function TeamReveal({ seriesId }: { seriesId: string }) {
  const [{ team, message }, formAction, pending] = useActionState(revealMyTeam, initialState);

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="series_id" value={seriesId} />
      {team && (
        <p role="status">
          Vous organisez le week-end <strong>{team.year}</strong>
          {team.teammates.length > 0 ? (
            <>
              {" "}
              avec <strong>{names.format(team.teammates)}</strong>.
            </>
          ) : (
            ", sans co-équipier."
          )}
        </p>
      )}
      {team && (
        <Link className="button button-secondary" href={`/series/${seriesId}/salon`}>
          Ouvrir le salon
        </Link>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      {!team && (
        <button className="button" disabled={pending}>
          {pending ? "Un instant…" : "Découvrir mon équipe"}
        </button>
      )}
    </form>
  );
}
