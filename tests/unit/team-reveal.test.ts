import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { revealMyTeam, type RevealState } from "@/app/series/reveal-actions";
import { TeamReveal } from "@/app/series/team-reveal";

const db = vi.hoisted(() => {
  const state = { result: {} as object };
  return { state, rpc: vi.fn(() => ({ maybeSingle: async () => state.result })) };
});
const action = vi.hoisted(() => ({ state: {} as object }));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: db.rpc }) }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useActionState: () => [action.state, () => {}, false],
}));
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => vi.clearAllMocks());

describe("revealMyTeam", () => {
  const reveal = () => {
    const data = new FormData();
    data.set("series_id", "series-1");
    // Ignored: the database only knows the session.
    data.set("profile_id", "someone-else");
    return revealMyTeam({}, data);
  };

  it("returns the caller's team, sending nothing but the series", async () => {
    const team = { year: 2028, teammates: ["Alice", "Bob"] };
    db.state.result = { data: team, error: null };
    expect(await reveal()).toEqual({ team });
    expect(db.rpc.mock.calls).toEqual([["reveal_my_team", { target_series_id: "series-1" }]]);
    expect(log).not.toHaveBeenCalled();
  });

  it("explains that there is no team", async () => {
    db.state.result = { data: null, error: null };
    expect(await reveal()).toEqual({ message: expect.stringMatching(/pas d'équipe/) });
  });

  it("reports a failure without its details", async () => {
    db.state.result = { data: null, error: { code: "22000", message: "secret detail" } };
    expect(JSON.stringify(await reveal())).not.toContain("secret detail");
    expect(log.mock.calls).toEqual([["Revealing a team failed:", "22000"]]);
  });
});

describe("TeamReveal", () => {
  const render = (state: RevealState) => {
    action.state = state;
    const html = renderToStaticMarkup(createElement(TeamReveal, { seriesId: "series-1" }));
    // React adds a script to forms rendered outside a browser.
    return { html, text: html.replace(/<script>.*?<\/script>|<[^>]+>/g, "") };
  };

  it("shows a button only at first", () => {
    const { html, text } = render({});
    expect(text).toBe("Découvrir mon équipe");
    expect(html).not.toContain("/salon");
  });

  it.each([
    [["Alice", "Bob"], "Vous organisez le week-end 2028 avec Alice et Bob."],
    [["Alice", "Bob", "Carol"], "Vous organisez le week-end 2028 avec Alice, Bob et Carol."],
    [["Alice"], "Vous organisez le week-end 2028 avec Alice."],
    [[], "Vous organisez le week-end 2028, sans co-équipier."],
  ])("describes a team with %j", (teammates, text) => {
    const { html, text: rendered } = render({ team: { year: 2028, teammates } });
    expect(rendered).toBe(`${text}Ouvrir le salon`);
    // The address tells nothing about the team.
    expect(html).toContain('href="/series/series-1/salon"');
  });

  it("keeps the button after a failure", () => {
    const { html, text } = render({ message: "Réessayez." });
    expect(html).toContain('role="alert"');
    expect(text).toContain("Découvrir mon équipe");
  });
});
