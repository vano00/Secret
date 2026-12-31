import Link from "next/link";
import { Suspense } from "react";
import { isTemporaryAuthError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "./auth/actions";
import { ProfileForm } from "./profile/profile-form";
import { StatusBadge } from "./series/status-badge";
import { TeamReveal } from "./series/team-reveal";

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
      <Dashboard userId={data.claims.sub} />
      <form action={signOut} className="card">
        <p>
          Vous êtes connecté avec l&apos;adresse <strong>{data.claims.email}</strong>.
        </p>
        <Link href="/profile">Modifier mon profil</Link>
        <button className="button button-secondary">Se déconnecter</button>
      </form>
    </>
  );
}

async function Dashboard({ userId }: { userId: string }) {
  const supabase = await createClient();
  // Row Level Security returns the user's own series, or all of them to the admin.
  const [{ data: series, error }, { data: profile }, participations] = await Promise.all([
    supabase.from("series").select("id, name, status").order("created_at"),
    supabase.from("profiles").select("first_name, email, is_admin").eq("id", userId).maybeSingle(),
    // The admin can read every participation: keep only their own.
    supabase.from("series_participants").select("series_id").eq("profile_id", userId),
  ]);

  if (error || participations.error) {
    console.error("Reading the series failed:", (error ?? participations.error)?.code);
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }

  const joined = new Set(participations.data.map(({ series_id }) => series_id));

  return (
    <>
      {profile?.first_name && <p>Bonjour {profile.first_name} !</p>}
      {profile && !profile.first_name && (
        <>
          <h2>Comment vous appelez-vous ?</h2>
          <ProfileForm firstName={null} email={profile.email} />
        </>
      )}
      <h2>{profile?.is_admin ? "Séries" : "Mes séries"}</h2>
      {series.length > 0 ? (
        <ul className="card list">
          {series.map(({ id, name, status }) => (
            <li key={id} className="stack">
              <div className="title-row">
                {profile?.is_admin ? (
                  <Link href={`/series/${id}`}>{name}</Link>
                ) : (
                  <span>{name}</span>
                )}
                <StatusBadge status={status} />
              </div>
              {status !== "preparation" && joined.has(id) && <TeamReveal seriesId={id} />}
            </li>
          ))}
        </ul>
      ) : (
        <p>Aucune série pour l&apos;instant.</p>
      )}
      {profile?.is_admin && (
        <Link className="button" href="/series/new">
          Nouvelle série
        </Link>
      )}
    </>
  );
}
