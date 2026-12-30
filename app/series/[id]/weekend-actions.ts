"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type YearState = { message?: string };

export type DatesState = {
  startsOn?: string;
  endsOn?: string;
  message?: string;
  saved?: boolean;
};

const FAILED = "L'opération n'a pas abouti. Réessayez dans un instant.";
const CLOSED = "La série n'est plus en préparation : les années ne peuvent plus changer.";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Row Level Security restricts these actions to the admin, and only allows
// adding or removing years during preparation.

function readTarget(formData: FormData) {
  return {
    seriesId: String(formData.get("series_id") ?? ""),
    year: Number(formData.get("year")),
  };
}

export async function addYear(_previous: YearState, formData: FormData): Promise<YearState> {
  const { seriesId, year } = readTarget(formData);

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { message: "Saisissez une année entre 2000 et 2100." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("series_weekends").insert({ series_id: seriesId, year });

  if (error?.code === "23505") return { message: `L'année ${year} est déjà dans la série.` };
  if (error?.code === "42501") return { message: CLOSED };
  if (error) {
    console.error("Adding a year failed:", error.code);
    return { message: FAILED };
  }

  revalidatePath(`/series/${seriesId}`);
  return {};
}

export async function removeYear(_previous: YearState, formData: FormData): Promise<YearState> {
  const { seriesId, year } = readTarget(formData);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("series_weekends")
    .delete()
    .eq("series_id", seriesId)
    .eq("year", year)
    .select("year");

  if (error) {
    console.error("Removing a year failed:", error.code);
    return { message: FAILED };
  }

  revalidatePath(`/series/${seriesId}`);
  return data.length > 0 ? {} : { message: CLOSED };
}

/** Saves both dates of a weekend, or clears them when both are empty. */
export async function saveDates(_previous: DatesState, formData: FormData): Promise<DatesState> {
  const { seriesId, year } = readTarget(formData);
  const startsOn = String(formData.get("starts_on") ?? "");
  const endsOn = String(formData.get("ends_on") ?? "");
  const refuse = (message: string) => ({ startsOn, endsOn, message });

  if (Boolean(startsOn) !== Boolean(endsOn)) {
    return refuse("Saisissez les deux dates, ou laissez les deux vides.");
  }
  if (startsOn) {
    if (!DATE_PATTERN.test(startsOn) || !DATE_PATTERN.test(endsOn)) {
      return refuse("Saisissez des dates valides.");
    }
    if (Number(startsOn.slice(0, 4)) !== year) {
      return refuse(`Le week-end doit commencer en ${year}.`);
    }
    if (endsOn < startsOn) return refuse("La fin doit être après le début.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("series_weekends")
    .update({ starts_on: startsOn || null, ends_on: endsOn || null })
    .eq("series_id", seriesId)
    .eq("year", year)
    .select("year");

  // 22008: the date does not exist, such as February 30.
  if (error?.code === "22008") return refuse("Saisissez des dates valides.");
  if (error || data.length === 0) {
    console.error("Saving weekend dates failed:", error?.code ?? "no row");
    return refuse(FAILED);
  }

  revalidatePath(`/series/${seriesId}`);
  return { startsOn, endsOn, saved: true };
}
