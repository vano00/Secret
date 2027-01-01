import { text } from "node:stream/consumers";
import { createElement } from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SeriesPage from "@/app/series/[id]/page";

const db = vi.hoisted(() => ({
  session: null as object | null,
  results: {} as Record<string, unknown>,
  rpc: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: db.session }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        maybeSingle: () => query,
        eq: () => query,
        then: (resolve: (value: object) => void) =>
          resolve({ data: db.results[table], error: null }),
      };
      return query;
    },
    rpc: db.rpc,
  }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "example.com" }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const PEOPLE = ["Alice", "Bob", "Carol", "David", "Emma", "Farid"];

/** What Row Level Security returns for a series that has been drawn. */
function given({ isAdmin = false, people = PEOPLE, status = "in_progress" }) {
  db.session = { claims: { sub: "me" } };
  db.results = {
    profiles: { is_admin: isAdmin },
    series: { name: "Les Alpes", status },
    series_weekends: [2031, 2032, 2033].map((year) => ({ year, starts_on: null, ends_on: null })),
    series_invitations: null,
    series_participants: people.map((name) => ({
      profile_id: name === "Alice" ? "me" : name,
      profiles: { first_name: name, email: `${name}@example.com` },
    })),
  };
}

async function render() {
  const errors: unknown[] = [];
  const params = Promise.resolve({ id: "series-1" });
  const page = createElement(SeriesPage, { params, searchParams: Promise.resolve({}) });
  const { prelude } = await prerenderToNodeStream(page, {
    onError: (error) => void errors.push((error as Error).message),
  });
  return { html: await text(prelude), errors };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.rpc.mockReturnValue({
    maybeSingle: async () => ({
      data: { assigned_count: 6, participant_count: 6, team_count: 3 },
      error: null,
    }),
  });
});

describe("the series page", () => {
  it.each(["a participant", "a signed-out visitor"])("does not exist for %s", async (visitor) => {
    given({ people: ["Alice"] });
    if (visitor === "a signed-out visitor") db.session = null;
    const { html, errors } = await render();
    expect(errors).toEqual(["NOT_FOUND"]);
    expect(html).not.toMatch(/Les Alpes|Alice|203\d/);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["who takes part", PEOPLE],
    ["who does not take part", PEOPLE.slice(1)],
  ])("only asks for the totals of the draw, for an admin %s", async (_label, people) => {
    given({ isAdmin: true, people });
    const { html, errors } = await render();
    expect(errors).toEqual([]);
    expect(html).toContain("3 équipes de 2");
    expect(html).not.toContain("Découvrir mon équipe");
    // Closed list: reveal_my_team must never be called from an admin page.
    expect(db.rpc.mock.calls).toEqual([["get_draw_summary", { target_series_id: "series-1" }]]);
  });

  it.each([
    ["preparation", false],
    ["in_progress", true],
    ["finished", false],
  ])("with the status %s, offers to cancel the draw: %s", async (status, offered) => {
    given({ isAdmin: true, status });
    const { html, errors } = await render();
    expect(errors).toEqual([]);
    expect(html.includes("Annuler le tirage")).toBe(offered);
  });
});
