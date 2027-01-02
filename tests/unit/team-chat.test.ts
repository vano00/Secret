import type { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, type Chat } from "@/app/api/series/[id]/messages/route";
import { sendMessage } from "@/app/series/[id]/salon/actions";
import { ChatView } from "@/app/series/[id]/salon/team-chat";

const db = vi.hoisted(() => ({ rpc: vi.fn(), series: {} as object }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: db.rpc,
    from: () => {
      const query = { select: () => query, eq: () => query, maybeSingle: async () => db.series };
      return query;
    },
  }),
}));
const log = vi.spyOn(console, "error").mockImplementation(() => {});

const MESSAGES = [
  { id: "1", sent_at: "2027-01-02T13:05:00Z", author: "Alice", is_mine: false, body: "<b>Ski ?" },
  { id: "2", sent_at: "2027-07-02T13:05:00Z", author: "Bob", is_mine: true, body: "Oui" },
];

beforeEach(() => {
  vi.clearAllMocks();
  db.series = { data: { name: "Les Alpes", status: "in_progress" }, error: null };
});

describe("GET /api/series/[id]/messages", () => {
  const get = () =>
    GET(new Request("http://localhost/?profile_id=someone-else") as NextRequest, {
      params: Promise.resolve({ id: "series-1" }),
    });

  it.each([
    ["in_progress", true],
    ["finished", false],
  ])("returns the caller's chat for a series %s, never cached", async (status, open) => {
    db.series = { data: { name: "Les Alpes", status }, error: null };
    db.rpc.mockResolvedValue({ data: MESSAGES, error: null });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ seriesName: "Les Alpes", open, messages: MESSAGES });
    // Nothing but the series: the database only knows the session.
    expect(db.rpc.mock.calls).toEqual([["get_team_messages", { target_series_id: "series-1" }]]);
  });

  it.each(["42501", "22P02"])("tells nothing to the admin without a team (%s)", async (code) => {
    // The admin can read the series itself.
    db.rpc.mockResolvedValue({ data: null, error: { code, message: "secret detail" } });
    const response = await get();
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({});
  });

  it("reports a failure without its details", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "22000", message: "secret detail" } });
    const response = await get();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({});
    expect(log.mock.calls).toEqual([["Reading a team chat failed:", "22000"]]);
  });
});

describe("sendMessage", () => {
  const send = (body: string) => {
    const data = new FormData();
    data.set("series_id", "series-1");
    data.set("body", body);
    // Ignored: the database only knows the session.
    data.set("author", "someone-else");
    return sendMessage({}, data);
  };

  it("sends the trimmed text and the series only", async () => {
    db.rpc.mockResolvedValue({ data: true, error: null });
    expect(await send("  Ski\r\nou raquettes ? ")).toEqual({});
    expect(db.rpc.mock.calls).toEqual([
      ["send_team_message", { target_series_id: "series-1", body: "Ski\nou raquettes ?" }],
    ]);
  });

  it.each(["", "  \n ", "x".repeat(2001)])("refuses an empty or too long text", async (body) => {
    expect(await send(body)).toEqual({ body: body.trim(), message: expect.stringMatching(/2000/) });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("explains that the chat is closed, and keeps the text", async () => {
    db.rpc.mockResolvedValue({ data: false, error: null });
    expect(await send("Ski")).toEqual({
      body: "Ski",
      message: expect.stringMatching(/salon est fermé/),
    });
  });

  it("reports a failure without its details, and keeps the text", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "22000", message: "secret detail" } });
    const state = await send("Ski");
    expect(state.body).toBe("Ski");
    expect(JSON.stringify(state)).not.toContain("secret detail");
    expect(log.mock.calls).toEqual([["Sending a team message failed:", "22000"]]);
  });
});

describe("ChatView", () => {
  const render = (props: { chat?: Chat; problem?: "no-team" | "unavailable" }) =>
    renderToStaticMarkup(
      createElement(ChatView, { seriesId: "series-1", onSent: async () => {}, ...props }),
    );
  const chat = { seriesName: "Les Alpes", open: true, messages: MESSAGES };

  it("shows authors, Zurich times and escaped texts, with a form", () => {
    const html = render({ chat });
    expect(html).toContain("Alice");
    expect(html).toContain("Vous");
    expect(html).toContain("14:05"); // Winter time.
    expect(html).toContain("15:05"); // Summer time.
    expect(html).toContain("&lt;b&gt;Ski ?");
    expect(html).toContain("<textarea");
  });

  it("is read-only once closed", () => {
    const html = render({ chat: { ...chat, open: false } });
    expect(html).toContain("&lt;b&gt;Ski ?");
    expect(html).toContain("le salon est fermé");
    expect(html).not.toContain("<textarea");
  });

  it("shows nothing but an explanation without a team", () => {
    const html = render({ problem: "no-team" });
    expect(html).toContain("pas d&#x27;équipe");
    expect(html).not.toContain("<textarea");
  });

  it("keeps the messages when a refresh fails", () => {
    const html = render({ chat, problem: "unavailable" });
    expect(html).toContain("Alice");
    expect(html).toContain('role="alert"');
  });
});
