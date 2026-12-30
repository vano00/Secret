"use client";

import { useActionState } from "react";
import { joinSeries, type JoinState } from "../actions";

const initialState: JoinState = {};

export function JoinForm({ invitationToken }: { invitationToken: string }) {
  const [state, formAction, pending] = useActionState(joinSeries, initialState);

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="invitation_token" value={invitationToken} />
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Inscription…" : "Rejoindre la série"}
      </button>
    </form>
  );
}
