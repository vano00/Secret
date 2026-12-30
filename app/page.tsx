import Link from "next/link";
import { Suspense } from "react";
import { isTemporaryAuthError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "./auth/actions";

export default function Home() {
  return (
    <main className="page">
      <h1>Secret Weekend</h1>
      <p>Des week-ends surprises entre amis.</p>
      <Suspense fallback={<p>Chargement…</p>}>
        <AccountStatus />
      </Suspense>
    </main>
  );
}

async function AccountStatus() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();

  // The session may still be valid: do not suggest signing in again.
  if (error && isTemporaryAuthError(error)) {
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }

  if (!data) {
    return (
      <Link className="button" href="/login">
        Se connecter
      </Link>
    );
  }

  return (
    <form action={signOut} className="card">
      <p>
        Vous êtes connecté avec l&apos;adresse <strong>{data.claims.email}</strong>.
      </p>
      <button className="button">Se déconnecter</button>
    </form>
  );
}
