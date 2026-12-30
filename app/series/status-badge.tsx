import type { Database } from "@/lib/supabase/database.types";

type Status = Database["public"]["Enums"]["series_status"];

const LABELS: Record<Status, string> = {
  preparation: "Préparation",
  in_progress: "En cours",
  finished: "Terminée",
};

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge badge-${status}`}>{LABELS[status]}</span>;
}
