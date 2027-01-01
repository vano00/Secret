import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelDraw, drawTeams } from "@/app/series/[id]/draw-actions";
import { setFinished } from "@/app/series/[id]/status-actions";
import { addYear, removeYear, saveDates } from "@/app/series/[id]/weekend-actions";
import { createSeries } from "@/app/series/new/actions";

// Every query builder method returns the same object, which resolves to `result`.
const db = vi.hoisted(() => {
  const state = { result: {} as object };
  const query = {
    insert: vi.fn(() => query),
    update: vi.fn(() => query),
    delete: vi.fn(() => query),
    eq: vi.fn(() => query),
    select: vi.fn(() => query),
    single: vi.fn(() => query),
    then: (resolve: (value: object) => void) => resolve(state.result),
  };
  return { state, query, rpc: vi.fn(async () => state.result) };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => db.query, rpc: db.rpc }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.spyOn(console, "error").mockImplementation(() => {});

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}

const failWith = (code: string) => {
  db.state.result = { data: null, error: { code } };
};

beforeEach(() => {
  vi.clearAllMocks();
  db.state.result = { data: [{ year: 2027 }], error: null };
});

describe("createSeries", () => {
  it("creates the series, then opens it", async () => {
    db.state.result = { data: { id: "new-id" }, error: null };
    await expect(createSeries({}, form({ name: "  Les Alpes " }))).rejects.toThrow(
      "redirect:/series/new-id",
    );
    expect(db.query.insert).toHaveBeenCalledWith({ name: "Les Alpes" });
  });

  it.each(["", "  ", "a".repeat(101)])("refuses the name %j", async (name) => {
    expect((await createSeries({}, form({ name }))).message).toMatch(/1 à 100/);
    expect(db.query.insert).not.toHaveBeenCalled();
  });

  it("keeps the name when the creation fails", async () => {
    failWith("42501");
    expect(await createSeries({}, form({ name: "Les Alpes" }))).toMatchObject({
      name: "Les Alpes",
      message: expect.stringMatching(/pas pu être créée/),
    });
  });
});

describe("addYear", () => {
  const add = (year: string) => addYear({}, form({ series_id: "id", year }));

  it("adds the year to the series", async () => {
    expect(await add("2027")).toEqual({});
    expect(db.query.insert).toHaveBeenCalledWith({ series_id: "id", year: 2027 });
  });

  it.each(["", "abc", "1999", "2101", "2027.5"])("refuses the year %j", async (year) => {
    expect((await add(year)).message).toMatch(/entre 2000 et 2100/);
    expect(db.query.insert).not.toHaveBeenCalled();
  });

  it.each([
    ["23505", /déjà dans la série/],
    ["42501", /plus en préparation/],
    ["XX000", /Réessayez/],
  ])("explains the %s error", async (code, message) => {
    failWith(code);
    expect((await add("2027")).message).toMatch(message);
  });
});

describe("removeYear", () => {
  const remove = () => removeYear({}, form({ series_id: "id", year: "2027" }));

  it("removes that year of that series only", async () => {
    expect(await remove()).toEqual({});
    expect(db.query.eq.mock.calls).toEqual([
      ["series_id", "id"],
      ["year", 2027],
    ]);
  });

  it("explains that years are locked after preparation", async () => {
    db.state.result = { data: [], error: null };
    expect((await remove()).message).toMatch(/plus en préparation/);
  });
});

describe("saveDates", () => {
  const save = (starts_on: string, ends_on: string) =>
    saveDates({}, form({ series_id: "id", year: "2027", starts_on, ends_on }));

  it.each([
    ["a weekend", "2027-06-04", "2027-06-06"],
    ["a single day", "2027-06-04", "2027-06-04"],
    ["New Year's Eve", "2027-12-31", "2028-01-02"],
  ])("saves %s", async (_label, startsOn, endsOn) => {
    expect(await save(startsOn, endsOn)).toMatchObject({ saved: true });
    expect(db.query.update).toHaveBeenCalledWith({ starts_on: startsOn, ends_on: endsOn });
  });

  it("clears both dates", async () => {
    expect(await save("", "")).toMatchObject({ saved: true });
    expect(db.query.update).toHaveBeenCalledWith({ starts_on: null, ends_on: null });
  });

  it.each([
    ["2027-06-04", "", /deux dates/],
    ["2027-06-06", "2027-06-04", /après le début/],
    ["2028-06-04", "2028-06-06", /commencer en 2027/],
    ["2027-6-4", "2027-06-06", /dates valides/],
  ])("refuses %j to %j and keeps the input", async (startsOn, endsOn, message) => {
    const state = await save(startsOn, endsOn);
    expect(state).toMatchObject({ startsOn, endsOn });
    expect(state.message).toMatch(message);
    expect(db.query.update).not.toHaveBeenCalled();
  });

  it("reports a refused update", async () => {
    db.state.result = { data: [], error: null };
    expect((await save("2027-06-04", "2027-06-06")).message).toMatch(/Réessayez/);
  });
});

describe("setFinished", () => {
  const change = (finished: string) => setFinished({}, form({ series_id: "id", finished }));

  it.each([
    ["true", "in_progress", "finished"],
    ["false", "finished", "in_progress"],
  ])("with finished=%s, goes from %s to %s", async (finished, from, to) => {
    expect(await change(finished)).toEqual({});
    expect(db.query.update).toHaveBeenCalledWith({ status: to });
    expect(db.query.eq).toHaveBeenCalledWith("status", from);
  });

  it("explains that nothing changed, or that it failed", async () => {
    db.state.result = { data: [], error: null };
    expect((await change("true")).message).toMatch(/déjà changé/);
    failWith("23514");
    expect((await change("true")).message).toMatch(/Réessayez/);
  });
});

describe("drawTeams", () => {
  const draw = (values = {}) => {
    const data = form({ series_id: "id", participant_count: "7", confirmed: "on", ...values });
    ["2027", "2028"].forEach((year) => data.append("year", year));
    return drawTeams({}, data);
  };

  it("starts the draw and answers nothing about its result", async () => {
    db.state.result = { data: true, error: null };
    expect(await draw()).toEqual({});
    expect(db.rpc).toHaveBeenCalledWith("draw_teams", {
      target_series_id: "id",
      confirmed_participant_count: 7,
      confirmed_years: [2027, 2028],
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("requires a confirmation", async () => {
    expect((await draw({ confirmed: "" })).message).toMatch(/Cochez/);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("explains that the series changed", async () => {
    db.state.result = { data: false, error: null };
    expect((await draw()).message).toMatch(/la série a changé/);
  });

  it("reports a failure without its details", async () => {
    const error = { code: "23502", message: "secret", details: "secret", hint: "secret" };
    db.state.result = { data: null, error };
    expect(await draw()).toEqual({ message: expect.stringMatching(/Réessayez/) });
    expect(vi.mocked(console.error).mock.calls).toEqual([["The draw failed:", "23502"]]);
  });
});

describe("cancelDraw", () => {
  const cancel = (confirmed = "on") => cancelDraw({}, form({ series_id: "id", confirmed }));

  it("cancels the draw of that series", async () => {
    db.state.result = { data: true, error: null };
    expect(await cancel()).toEqual({});
    expect(db.rpc.mock.calls).toEqual([["cancel_draw", { target_series_id: "id" }]]);
    expect(revalidatePath).toHaveBeenCalledWith("/series/id");
  });

  it("requires a confirmation", async () => {
    expect((await cancel("")).message).toMatch(/Cochez/);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("explains a refusal", async () => {
    db.state.result = { data: false, error: null };
    expect((await cancel()).message).toMatch(/n'a pas été annulé/);
  });

  it("reports a failure without its details", async () => {
    const error = { code: "42501", message: "secret", details: "secret", hint: "secret" };
    db.state.result = { data: null, error };
    expect(await cancel()).toEqual({ message: expect.stringMatching(/Réessayez/) });
    expect(vi.mocked(console.error).mock.calls).toEqual([["Cancelling the draw failed:", "42501"]]);
  });
});
