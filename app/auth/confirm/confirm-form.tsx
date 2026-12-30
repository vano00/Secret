"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmSignIn, type ConfirmState } from "../actions";

const initialState: ConfirmState = { status: "idle" };

type Props = { tokenHash: string; invitationToken?: string };

export function ConfirmForm({ tokenHash, invitationToken }: Props) {
  const [state, formAction, pending] = useActionState(confirmSignIn, initialState);

  if (state.status === "invalid") {
    return (
      <div className="card">
        <p className="error" role="alert">
          {state.message}
        </p>
        <Link className="button" href={invitationToken ? `/invitation/${invitationToken}` : "/login"}>
          Demander un nouveau lien
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="card">
      <p>Appuyez sur le bouton pour vous connecter sur cet appareil.</p>
      <input type="hidden" name="token_hash" value={tokenHash} />
      {invitationToken && <input type="hidden" name="invitation_token" value={invitationToken} />}
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Connexion…" : "Me connecter"}
      </button>
    </form>
  );
}
