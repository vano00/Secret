import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DrawSummary } from "@/app/series/[id]/draw-summary";

const db = vi.hoisted(() => {
  const state = { result: {} as object };
  return { state, rpc: vi.fn(() => ({ maybeSingle: async () => state.result })) };
});

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: db.rpc }) }));
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => vi.clearAllMocks());

const render = async (yearCount: number) =>
  renderToStaticMarkup(await DrawSummary({ seriesId: "series-1", yearCount }));

const answer = (assigned_count: number, participant_count: number, team_count: number) => {
  db.state.result = { data: { assigned_count, participant_count, team_count }, error: null };
};

describe("DrawSummary", () => {
  it.each([
    [12, 3, "12/12 participants assignés, 3 équipes formées (3 équipes de 4)"],
    [10, 3, "10/10 participants assignés, 3 équipes formées (1 équipe de 4, 2 équipes de 3)"],
    [11, 3, "11/11 participants assignés, 3 équipes formées (2 équipes de 4, 1 équipe de 3)"],
    [6, 3, "6/6 participants assignés, 3 équipes formées (3 équipes de 2)"],
    [4, 3, "4/4 participants assignés, 3 équipes formées (1 équipe de 2, 2 équipes de 1)"],
    [3, 1, "3/3 participants assignés, 1 équipe formée (1 équipe de 3)"],
  ])("describes a draw of %i people over %i years", async (people, years, text) => {
    answer(people, people, years);
    const html = await render(years);
    expect(html).toContain(text);
    expect(html).not.toContain("incomplet");
    expect(db.rpc).toHaveBeenCalledWith("get_draw_summary", { target_series_id: "series-1" });
  });

  it.each([
    [11, 12, 3],
    [12, 12, 2],
    [0, 0, 0],
  ])("warns about an incomplete draw (%i/%i, %i teams)", async (assigned, people, teams) => {
    answer(assigned, people, teams);
    const html = await render(3);
    expect(html).toContain("incomplet");
    expect(html).not.toContain(" de ");
  });

  it("warns when there is no draw", async () => {
    db.state.result = { data: null, error: null };
    expect(await render(3)).toContain("Aucun tirage");
  });

  it("reports a failure without its details", async () => {
    db.state.result = { data: null, error: { code: "22000", message: "secret detail" } };
    expect(await render(3)).not.toContain("secret detail");
    expect(log.mock.calls).toEqual([["Checking the draw failed:", "22000"]]);
  });
});
