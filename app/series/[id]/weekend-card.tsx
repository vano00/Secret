"use client";

import { useActionState } from "react";
import { removeYear, saveDates, type DatesState, type YearState } from "./weekend-actions";

type Props = {
  seriesId: string;
  year: number;
  startsOn: string | null;
  endsOn: string | null;
  removable: boolean;
};

export function WeekendCard({ seriesId, year, startsOn, endsOn, removable }: Props) {
  const initialDates: DatesState = { startsOn: startsOn ?? "", endsOn: endsOn ?? "" };
  const initialYear: YearState = {};
  const [dates, saveAction, saving] = useActionState(saveDates, initialDates);
  const [removal, removeAction, removing] = useActionState(removeYear, initialYear);
  const message = dates.message ?? removal.message;

  const target = (
    <>
      <input type="hidden" name="series_id" value={seriesId} />
      <input type="hidden" name="year" value={year} />
    </>
  );

  return (
    // The shared name keeps a single year open at a time.
    <details className="card accordion" name="weekends">
      <summary>
        <h3>{year}</h3>
      </summary>
      <div className="accordion-content">
        <form action={saveAction} className="stack">
          {target}
          <div className="field-row">
            <div className="field">
              <label htmlFor={`starts-on-${year}`}>Début</label>
              <input
                id={`starts-on-${year}`}
                name="starts_on"
                type="date"
                min={`${year}-01-01`}
                max={`${year}-12-31`}
                defaultValue={dates.startsOn}
              />
            </div>
            <div className="field">
              <label htmlFor={`ends-on-${year}`}>Fin</label>
              <input
                id={`ends-on-${year}`}
                name="ends_on"
                type="date"
                min={`${year}-01-01`}
                defaultValue={dates.endsOn}
              />
            </div>
          </div>
          {message && (
            <p className="error" role="alert">
              {message}
            </p>
          )}
          {dates.saved && !saving && <p role="status">Dates enregistrées.</p>}
          <button className="button" disabled={saving}>
            {saving ? "Enregistrement…" : "Enregistrer les dates"}
          </button>
        </form>
        {removable && (
          <form action={removeAction}>
            {target}
            <button className="button button-secondary" disabled={removing}>
              Supprimer l&apos;année {year}
            </button>
          </form>
        )}
      </div>
    </details>
  );
}
