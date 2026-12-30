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
    <>
      <SeriesList userId={data.claims.sub} />
      <form action={signOut} className="card">
        <p>
          Vous êtes connecté avec l&apos;adresse <strong>{data.claims.email}</strong>.
        </p>
        <button className="button button-secondary">Se déconnecter</button>
      </form>
    </>
  );
}

async function SeriesList({ userId }: { userId: string }) {
  const supabase = await createClient();
  // Row Level Security returns the user's own series, or all of them to the admin.
  const [{ data: series, error }, { data: profile }] = await Promise.all([
    supabase.from("series").select("id, name").order("created_at"),
    supabase.from("profiles").select("is_admin").eq("id", userId).maybeSingle(),
  ]);

  if (error) {
    console.error("Reading the series failed:", error.code);
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }

  return (
    <>
      <h2>{profile?.is_admin ? "Séries" : "Mes séries"}</h2>
      {series.length > 0 ? (
        <ul className="card list">
          {series.map(({ id, name }) => (
            <li key={id}>{profile?.is_admin ? <Link href={`/series/${id}`}>{name}</Link> : name}</li>
          ))}
        </ul>
      ) : (
        <p>Aucune série pour l&apos;instant.</p>
      )}
    </>
  );
}
