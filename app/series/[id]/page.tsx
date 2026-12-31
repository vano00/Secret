import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { AddYearForm } from "./add-year-form";
import { StatusBadge } from "../status-badge";
import { DrawForm } from "./draw-form";
import { DrawSummary } from "./draw-summary";
import { InvitationCard } from "./invitation-card";
import { StatusForm } from "./status-form";
import { WeekendCard } from "./weekend-card";

export const metadata: Metadata = { title: "Série – Secret Weekend" };

export default function SeriesPage({ params }: PageProps<"/series/[id]">) {
  return (
    <main className="page">
      <Link href="/">← Accueil</Link>
      <Suspense fallback={<p>Chargement…</p>}>
        <SeriesAdmin params={params} />
      </Suspense>
    </main>
  );
}

/** Admin only. Never show anything about teams here. */
async function SeriesAdmin({ params }: Pick<PageProps<"/series/[id]">, "params">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: session } = await supabase.auth.getClaims();
  if (!session) notFound();

  const [profile, series, weekends, invitation, participants] = await Promise.all([
    supabase.from("profiles").select("is_admin").eq("id", session.claims.sub).maybeSingle(),
    supabase.from("series").select("name, status").eq("id", id).maybeSingle(),
    supabase
      .from("series_weekends")
      .select("year, starts_on, ends_on")
      .eq("series_id", id)
      .order("year"),
    supabase.from("series_invitations").select("token").eq("series_id", id).maybeSingle(),
    supabase
      .from("series_participants")
      .select("profile_id, profiles (first_name, email)")
      .eq("series_id", id)
      .order("joined_at"),
  ]);

  // 22P02: the address does not contain a valid identifier.
  if (series.error?.code === "22P02") notFound();
  const error =
    profile.error ?? series.error ?? weekends.error ?? invitation.error ?? participants.error;
  if (error) {
    console.error("Reading a series failed:", error.code);
    return (
      <p className="error" role="alert">
        Le service est momentanément indisponible. Rechargez la page dans un instant.
      </p>
    );
  }
  if (!profile.data?.is_admin || !series.data) notFound();

  const requestHeaders = await headers();
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "http";
  const siteUrl = `${protocol}://${requestHeaders.get("host")}`;
  const people = participants.data ?? [];
  const years = weekends.data ?? [];
  const inPreparation = series.data.status === "preparation";
  // Same rule as in draw_teams: one team of 3 or 4 per year.
  const drawable =
    years.length > 0 && people.length >= 3 * years.length && people.length <= 4 * years.length;
  const nextYear = (years.at(-1)?.year ?? new Date().getFullYear()) + 1;

  return (
    <>
      <div className="title-row">
        <h1>{series.data.name}</h1>
        <StatusBadge status={series.data.status} />
      </div>
      <h2>Week-ends ({years.length})</h2>
      <p>Un week-end par année. Les dates peuvent être saisies plus tard, même après le tirage.</p>
      {years.map(({ year, starts_on, ends_on }) => (
        <WeekendCard
          key={year}
          seriesId={id}
          year={year}
          startsOn={starts_on}
          endsOn={ends_on}
          removable={inPreparation}
        />
      ))}
      {inPreparation && <AddYearForm key={nextYear} seriesId={id} nextYear={nextYear} />}
      <h2>Invitation</h2>
      {inPreparation ? (
        <InvitationCard
          seriesId={id}
          url={invitation.data && `${siteUrl}/invitation/${invitation.data.token}`}
        />
      ) : (
        <p>La série n&apos;est plus en préparation : les inscriptions sont closes.</p>
      )}
      <h2>Participants ({people.length})</h2>
      {people.length > 0 ? (
        <ul className="card list">
          {people.map(({ profile_id, profiles }) => (
            <li key={profile_id}>{profiles.first_name ?? profiles.email}</li>
          ))}
        </ul>
      ) : (
        <p>Personne n&apos;a encore rejoint la série.</p>
      )}
      {inPreparation ? (
        <>
          <h2>Tirage</h2>
          {drawable ? (
            <DrawForm
              seriesId={id}
              participantCount={people.length}
              years={years.map(({ year }) => year)}
            />
          ) : (
            <p>
              {years.length === 0
                ? "Ajoutez d'abord les années de la série."
                : `Il faut une équipe de 3 ou 4 par année, donc de ${3 * years.length} à ${4 * years.length} participants pour ${years.length} ${years.length > 1 ? "années" : "année"}. Vous en avez ${people.length} : ajustez les années ou les inscriptions.`}
            </p>
          )}
        </>
      ) : (
        <>
          <h2>Tirage</h2>
          <DrawSummary seriesId={id} yearCount={years.length} />
          <h2>Statut</h2>
          <StatusForm seriesId={id} finished={series.data.status === "finished"} />
        </>
      )}
    </>
  );
}
