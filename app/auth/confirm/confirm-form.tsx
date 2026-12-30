"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmSignIn, type ConfirmState } from "../actions";

const initialState: ConfirmState = { status: "idle" };

export function ConfirmForm({ tokenHash }: { tokenHash: string }) {
  const [state, formAction, pending] = useActionState(confirmSignIn, initialState);

  if (state.status === "invalid") {
    return (
      <div className="card">
        <p className="error" role="alert">
          {state.message}
        </p>
        <Link className="button" href="/login">
          Demander un nouveau lien
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="card">
      <p>Appuyez sur le bouton pour vous connecter sur cet appareil.</p>
      <input type="hidden" name="token_hash" value={tokenHash} />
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
