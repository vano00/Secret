import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export type Chat = {
  seriesName: string;
  /** False once the series is finished: the chat is then read-only. */
  open: boolean;
  messages: { id: string; sent_at: string; author: string; is_mine: boolean; body: string }[];
};

const headers = { "Cache-Control": "private, no-store" };
// No right to call the function, no team in the series, or an invalid identifier.
const NOT_FOUND = ["42501", "22P02"];

/**
 * The chat of the caller's own team, which the database finds from the session.
 * Never add a parameter such as the time of the last message: teammates would
 * send the same one, and request logs would then show who is with whom.
 */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/series/[id]/messages">) {
  const { id } = await params;
  const supabase = await createClient();
  const [messages, series] = await Promise.all([
    supabase.rpc("get_team_messages", { target_series_id: id }),
    supabase.from("series").select("name, status").eq("id", id).maybeSingle(),
  ]);

  // The same answer whatever the reason, including for the admin.
  if (messages.error && NOT_FOUND.includes(messages.error.code)) {
    return Response.json({}, { status: 404, headers });
  }
  if (messages.error || !series.data) {
    // The code only: never log anything else about a team.
    console.error("Reading a team chat failed:", (messages.error ?? series.error)?.code);
    return Response.json({}, { status: 503, headers });
  }

  const chat: Chat = {
    seriesName: series.data.name,
    open: series.data.status === "in_progress",
    messages: messages.data,
  };
  return Response.json(chat, { headers });
}
