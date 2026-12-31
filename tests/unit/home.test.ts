import { text } from "node:stream/consumers";
import { createElement } from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";

type Result = { data: unknown; error: { code: string } | null };

const db = vi.hoisted(() => ({ results: {} as Record<string, object>, eq: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: "me", email: "me@example.com" } } }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        maybeSingle: () => query,
        eq: (column: string, value: string) => {
          db.eq(table, column, value);
          return query;
        },
        then: (resolve: (value: object) => void) => resolve(db.results[table]),
      };
      return query;
    },
  }),
}));
vi.mock("@/app/auth/actions", () => ({ signOut: vi.fn() }));
vi.mock("@/app/profile/actions", () => ({ saveProfile: vi.fn() }));
vi.mock("@/app/series/reveal-actions", () => ({ revealMyTeam: vi.fn() }));
vi.spyOn(console, "error").mockImplementation(() => {});

const BUTTON = "Découvrir mon équipe";
const ok = (data: unknown): Result => ({ data, error: null });

function given({ isAdmin = false, status = "in_progress", joined = true }) {
  db.results = {
    series: ok([{ id: "series-1", name: "Les Alpes", status }]),
    profiles: ok({ first_name: "Alice", email: "me@example.com", is_admin: isAdmin }),
    series_participants: ok(joined ? [{ series_id: "series-1" }] : []),
  };
}

const render = async () => text((await prerenderToNodeStream(createElement(Home))).prelude);

beforeEach(() => vi.clearAllMocks());

describe("the reveal button on the home page", () => {
  it.each([
    { status: "in_progress" },
    { status: "finished" },
    { status: "in_progress", isAdmin: true },
  ])("is shown to a participant once the series is drawn: %j", async (situation) => {
    given(situation);
    expect(await render()).toContain(BUTTON);
    // The admin can read every participation: only their own may count.
    expect(db.eq).toHaveBeenCalledWith("series_participants", "profile_id", "me");
  });

  it.each([
    { status: "preparation" },
    { status: "preparation", isAdmin: true },
    { status: "in_progress", isAdmin: true, joined: false },
  ])("is hidden before the draw and from non-participants: %j", async (situation) => {
    given(situation);
    const html = await render();
    expect(html).toContain("Les Alpes");
    expect(html).not.toContain(BUTTON);
  });

  it("gives way to an error when participations cannot be read", async () => {
    given({});
    db.results.series_participants = { data: null, error: { code: "57014" } };
    const html = await render();
    expect(html).toContain("momentanément indisponible");
    expect(html).not.toContain(BUTTON);
  });
});
