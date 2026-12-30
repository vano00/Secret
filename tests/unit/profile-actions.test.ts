import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateProfile } from "@/app/profile/actions";

const db = vi.hoisted(() => ({ getClaims: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: db.getClaims },
    from: () => ({ update: db.update }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.spyOn(console, "error").mockImplementation(() => {});

function save(firstName: string) {
  const data = new FormData();
  data.set("first_name", firstName);
  return updateProfile({}, data);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.getClaims.mockResolvedValue({ data: { claims: { sub: "alice-id" } } });
  db.update.mockReturnValue({ eq: db.eq });
  db.eq.mockReturnValue({ select: db.select });
  db.select.mockResolvedValue({ data: [{ id: "alice-id" }], error: null });
});

describe("updateProfile", () => {
  it("saves the trimmed first name of the signed-in user", async () => {
    await expect(save("  Zoé ")).rejects.toThrow(/^redirect:\/$/);
    expect(db.update).toHaveBeenCalledWith({ first_name: "Zoé" });
    expect(db.eq).toHaveBeenCalledWith("id", "alice-id");
  });

  it.each(["", "   ", "a".repeat(51)])("refuses the first name %j", async (firstName) => {
    expect((await save(firstName)).message).toMatch(/1 à 50 caractères/);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("sends signed-out users to the login page", async () => {
    db.getClaims.mockResolvedValue({ data: null });
    await expect(save("Zoé")).rejects.toThrow("redirect:/login");
    expect(db.update).not.toHaveBeenCalled();
  });

  it("does not mistake an outage for a signed-out user", async () => {
    db.getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError("", 503) });
    expect((await save("Zoé")).message).toMatch(/Réessayez/);
  });

  it.each([
    { data: null, error: { code: "XX000" } },
    { data: [], error: null },
  ])("keeps the input when nothing was saved: %j", async (result) => {
    db.select.mockResolvedValue(result);
    const state = await save("Zoé");
    expect(state.firstName).toBe("Zoé");
    expect(state.message).toMatch(/Réessayez/);
  });
});
