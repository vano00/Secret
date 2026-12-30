import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "Confirmer la connexion – Secret Weekend",
  // The address contains a sign-in token: never send it to other sites.
  // "no-referrer" would break the form without JavaScript (Origin: null).
  referrer: "same-origin",
};

export default function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  return (
    <main className="page">
      <h1>Bienvenue</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        <Confirmation searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// The token is only used on click: some mail services open links to scan them,
// which would consume it.
async function Confirmation({
  searchParams,
}: Pick<PageProps<"/auth/confirm">, "searchParams">) {
  const { token_hash: tokenHash } = await searchParams;
  return <ConfirmForm tokenHash={typeof tokenHash === "string" ? tokenHash : ""} />;
}
