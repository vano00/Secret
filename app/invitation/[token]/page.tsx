import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/app/login/login-form";
import { createClient } from "@/lib/supabase/server";
import { JoinForm } from "./join-form";

export const metadata: Metadata = {
  title: "Invitation – Secret Weekend",
  robots: { index: false },
};

type Props = Pick<PageProps<"/invitation/[token]">, "params">;

export default function InvitationPage({ params }: PageProps<"/invitation/[token]">) {
  return (
    <main className="page">
      <h1>Invitation</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        <Invitation params={params} />
      </Suspense>
    </main>
  );
}

async function Invitation({ params }: Props) {
  const { token } = await params;
  const supabase = await createClient();
  const [{ data: invitations, error }, { data: session }] = await Promise.all([
    supabase.rpc("get_invitation", { invitation_token: token }),
    supabase.auth.getClaims(),
  ]);

  if (error) {
    console.error("Reading an invitation failed:", error.code);
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }

  const invitation = invitations[0];
  if (!invitation) {
    return <p>Ce lien d&apos;invitation n&apos;est plus valable. Demandez-en un nouveau.</p>;
  }

  if (invitation.already_joined) {
    return (
      <>
        <p>
          Vous participez déjà à la série <strong>{invitation.series_name}</strong>.
        </p>
        <Link className="button" href="/">
          Aller à l&apos;accueil
        </Link>
      </>
    );
  }

  return (
    <>
      <p>
        Vous êtes invité à rejoindre la série <strong>{invitation.series_name}</strong>.
      </p>
      {session ? <JoinForm invitationToken={token} /> : <LoginForm invitationToken={token} />}
    </>
  );
}
