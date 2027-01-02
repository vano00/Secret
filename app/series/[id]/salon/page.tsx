import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TeamChat } from "./team-chat";

export const metadata: Metadata = { title: "Salon – Secret Weekend" };

/** The same page for everyone: only the messages depend on the signed-in user. */
export default function ChatPage({ params }: PageProps<"/series/[id]/salon">) {
  return (
    <main className="page">
      <Link href="/">← Accueil</Link>
      <h1>Salon de l&apos;équipe</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        {params.then(({ id }) => (
          <TeamChat seriesId={id} />
        ))}
      </Suspense>
    </main>
  );
}
