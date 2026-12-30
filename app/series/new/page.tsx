import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { NewSeriesForm } from "./new-series-form";

export const metadata: Metadata = { title: "Nouvelle série – Secret Weekend" };

export default function NewSeriesPage() {
  return (
    <main className="page">
      <Link href="/">← Accueil</Link>
      <h1>Nouvelle série</h1>
      <Suspense fallback={<p>Chargement…</p>}>
        <AdminForm />
      </Suspense>
    </main>
  );
}

async function AdminForm() {
  const supabase = await createClient();
  const { data: session } = await supabase.auth.getClaims();
  if (!session) notFound();

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", session.claims.sub)
    .maybeSingle();

  if (error) {
    console.error("Reading a profile failed:", error.code);
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }
  if (!profile?.is_admin) notFound();

  return <NewSeriesForm />;
}
