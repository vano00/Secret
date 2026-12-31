import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DrawForm } from "@/app/series/[id]/draw-form";

vi.mock("@/app/series/[id]/draw-actions", () => ({ drawTeams: vi.fn() }));

const render = (participantCount: number, years: number[]) =>
  renderToStaticMarkup(createElement(DrawForm, { seriesId: "series-1", participantCount, years }));

describe("DrawForm", () => {
  it("does not warn from three years on", () => {
    const html = render(6, [2031, 2032, 2033]);
    expect(html).toContain("Les 6 participants seront répartis en équipes équilibrées");
    expect(html).not.toContain("Attention");
  });

  it("warns that the secret is weak with two years, without blocking", () => {
    const html = render(4, [2031, 2032]);
    expect(html).toContain("Attention");
    expect(html).toContain("Lancer le tirage");
    expect(html).not.toContain("disabled");
  });
});
