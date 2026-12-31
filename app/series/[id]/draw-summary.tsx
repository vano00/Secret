import { createClient } from "@/lib/supabase/server";

type Props = { seriesId: string; yearCount: number };

/** Admin only: totals that tell whether the draw is complete, and nothing else. */
export async function DrawSummary({ seriesId, yearCount }: Props) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("get_draw_summary", { target_series_id: seriesId })
    .maybeSingle();

  if (error) {
    // The code only: never log anything else about the draw.
    console.error("Checking the draw failed:", error.code);
    return (
      <p className="error" role="alert">
        Le tirage n&apos;a pas pu être vérifié. Rechargez la page dans un instant.
      </p>
    );
  }
  if (!data) {
    return (
      <p className="error" role="alert">
        Aucun tirage n&apos;est enregistré pour cette série.
      </p>
    );
  }

  const { assigned_count: assigned, participant_count: participants, team_count: teams } = data;
  const complete = assigned > 0 && assigned === participants && teams === yearCount;

  return (
    <div className="card">
      <p>
        {assigned}/{participants} {participants > 1 ? "participants assignés" : "participant assigné"},{" "}
        {teams} {teams > 1 ? "équipes formées" : "équipe formée"}
        {complete && ` (${describeSizes(participants, teams)})`}
      </p>
      {!complete && (
        <p className="error" role="alert">
          Le tirage est incomplet.
        </p>
      )}
    </div>
  );
}

/**
 * Deduced from the two totals, as the draw balances the teams: the real sizes
 * are never read. Epic 7 will have to review this, since teams may then change.
 */
function describeSizes(participants: number, teams: number) {
  const size = Math.floor(participants / teams);
  const larger = participants % teams;
  return [
    { count: larger, size: size + 1 },
    { count: teams - larger, size },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, size }) => `${count} ${count > 1 ? "équipes" : "équipe"} de ${size}`)
    .join(", ");
}
