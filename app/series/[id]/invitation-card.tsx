"use client";

import { useActionState, useState } from "react";
import { createInvitation, disableInvitation, type InvitationState } from "./actions";

const initialState: InvitationState = {};

export function InvitationCard({ seriesId, url }: { seriesId: string; url: string | null }) {
  const [state, formAction, pending] = useActionState(
    url ? disableInvitation : createInvitation,
    initialState,
  );
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url!);
      setCopied(true);
    } catch {
      // Clipboard refused by the browser: the link can still be selected.
    }
  }

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      {url ? (
        <>
          <div className="field">
            <label htmlFor="invitation-url">Lien à partager avec vos amis</label>
            <input id="invitation-url" readOnly value={url} />
          </div>
          <button type="button" className="button" onClick={copy}>
            {copied ? "Lien copié" : "Copier le lien"}
          </button>
          <p>Toute personne qui a ce lien peut s&apos;inscrire. Désactivez-le une fois le groupe complet.</p>
        </>
      ) : (
        <p>Aucun lien actif : personne ne peut rejoindre la série.</p>
      )}
      {state.message && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className={url ? "button button-secondary" : "button"} disabled={pending}>
        {url ? "Désactiver le lien" : "Créer un lien d'invitation"}
      </button>
    </form>
  );
}
