import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmForm } from "@/app/auth/confirm/confirm-form";

export const metadata: Metadata = {
  title: "Confirmer l'inscription – Secret Weekend",
  // The address contains a sign-in token, see /auth/confirm.
  referrer: "same-origin",
  robots: { index: false },
};

type Props = PageProps<"/invitation/[token]/confirm">;

export default function ConfirmInvitationPage({ params, searchParams }: Props) {
  return (
    <main className="page">
      <h1>Bienvenue</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        <Confirmation params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Confirmation({ params, searchParams }: Props) {
  const [{ token }, { token_hash: tokenHash }] = await Promise.all([params, searchParams]);
  return (
    <ConfirmForm
      tokenHash={typeof tokenHash === "string" ? tokenHash : ""}
      invitationToken={token}
    />
  );
}
