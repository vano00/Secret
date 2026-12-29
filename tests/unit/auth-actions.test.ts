import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmSignIn, requestSignInLink, signOut } from "@/app/auth/actions";

const auth = vi.hoisted(() => ({
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://app.example.com" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}

const logged = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe("requestSignInLink", () => {
  const request = (email: string) => requestSignInLink({ status: "idle" }, form({ email }));

  it("sends a link to the normalised address, back to the current site", async () => {
    expect(await request("  Alice@Example.com ")).toEqual({
      status: "sent",
      email: "alice@example.com",
    });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "alice@example.com",
      options: { emailRedirectTo: "https://app.example.com/auth/confirm" },
    });
  });

  it.each(["", "alice", "alice@example", "a b@example.com"])(
    "rejects the invalid address %j without sending anything",
    async (email) => {
      expect(await request(email)).toMatchObject({ status: "error" });
      expect(auth.signInWithOtp).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["over_email_send_rate_limit", /Trop de demandes/],
    ["unexpected_failure", /n'a pas pu être envoyé/],
  ])("explains the %s error and never logs the address", async (code, message) => {
    auth.signInWithOtp.mockResolvedValue({ error: { code } });
    const state = await request("alice@example.com");
    expect(state).toMatchObject({ status: "error", email: "alice@example.com" });
    expect(state.message).toMatch(message);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("alice");
  });
});

describe("confirmSignIn", () => {
  it("opens the session, then goes to the home page", async () => {
    await expect(confirmSignIn({}, form({ token_hash: "hash" }))).rejects.toThrow("redirect:/");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "hash", type: "email" });
  });

  it("refuses an expired or used link", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: "otp_expired" } });
    expect((await confirmSignIn({}, form({ token_hash: "hash" }))).message).toMatch(/expiré/);
  });

  it("refuses a link without a token", async () => {
    expect((await confirmSignIn({}, form({}))).message).toMatch(/expiré/);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("signOut", () => {
  it("signs out of this device, then goes to the home page", async () => {
    await expect(signOut()).rejects.toThrow("redirect:/");
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
