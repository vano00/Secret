import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { isTemporaryAuthError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Mon profil – Secret Weekend" };

export default function ProfilePage() {
  return (
    <main className="page">
      <Link href="/">← Accueil</Link>
      <h1>Mon profil</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const supabase = await createClient();
  const { data: session, error: sessionError } = await supabase.auth.getClaims();
  if (sessionError && isTemporaryAuthError(sessionError)) return <Unavailable />;
  if (!session) redirect("/login");

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("first_name, email")
    .eq("id", session.claims.sub)
    .single();

  if (error) {
    console.error("Reading a profile failed:", error.code);
    return <Unavailable />;
  }

  return <ProfileForm firstName={profile.first_name} email={profile.email} />;
}

function Unavailable() {
  return (
    <p className="error" role="alert">
      Le service est momentanément indisponible. Rechargez la page dans un instant.
    </p>
  );
}
