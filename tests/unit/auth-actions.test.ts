import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmSignIn, requestSignInLink, signOut } from "@/app/auth/actions";
import { joinSeries } from "@/app/invitation/actions";

const auth = vi.hoisted(() => ({
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
}));
const rpc = vi.hoisted(() => vi.fn());
const request = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth, rpc }) }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const TOKEN = "0123456789abcdef0123456789abcdef";

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}

const logged = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  request.headers = new Headers({ origin: "https://app.example.com" });
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe("requestSignInLink", () => {
  const requestLink = (email: string) => requestSignInLink({ status: "idle" }, form({ email }));

  it("sends a link to the normalised address, back to the current site", async () => {
    expect(await requestLink("  Alice@Example.com ")).toEqual({
      status: "sent",
      email: "alice@example.com",
    });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "alice@example.com",
      options: {
        emailRedirectTo: "https://app.example.com/auth/confirm",
        shouldCreateUser: false,
      },
    });
  });

  it.each(["", "alice", "alice@example", "a b@example.com"])(
    "rejects the invalid address %j without sending anything",
    async (email) => {
      expect(await requestLink(email)).toMatchObject({ status: "error" });
      expect(auth.signInWithOtp).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["over_email_send_rate_limit", /Trop de demandes/],
    ["unexpected_failure", /n'a pas pu être envoyé/],
  ])("explains the %s error and never logs the address", async (code, message) => {
    auth.signInWithOtp.mockResolvedValue({ error: { code } });
    const state = await requestLink("alice@example.com");
    expect(state).toMatchObject({ status: "error", email: "alice@example.com" });
    expect(state.message).toMatch(message);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("alice");
  });
});

describe("requestSignInLink without an Origin header", () => {
  it("sends nothing, as the link would be broken", async () => {
    request.headers = new Headers();
    const state = await requestSignInLink({ status: "idle" }, form({ email: "a@example.com" }));
    expect(state).toMatchObject({ status: "error", email: "a@example.com" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });
});

describe("confirmSignIn", () => {
  const confirm = (values: Record<string, string>) =>
    confirmSignIn({ status: "idle" }, form(values));

  it("opens the session, then goes to the home page", async () => {
    await expect(confirm({ token_hash: "hash" })).rejects.toThrow("redirect:/");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "hash", type: "email" });
  });

  it("refuses an expired or used link", async () => {
    auth.verifyOtp.mockResolvedValue({ error: new AuthApiError("", 403, "otp_expired") });
    expect(await confirm({ token_hash: "hash" })).toMatchObject({ status: "invalid" });
  });

  it.each([
    ["a network failure", new AuthRetryableFetchError("", 0)],
    ["an outage", new AuthRetryableFetchError("", 503)],
    ["a server error", new AuthApiError("", 500, "unexpected_failure")],
    ["a rate limit", new AuthApiError("", 429, "over_request_rate_limit")],
  ])("lets the user retry the same link after %s", async (_label, error) => {
    auth.verifyOtp.mockResolvedValue({ error });
    expect(await confirm({ token_hash: "hash" })).toMatchObject({ status: "retry" });
  });

  it("refuses a link without a token", async () => {
    expect(await confirm({})).toMatchObject({ status: "invalid" });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("signOut", () => {
  it("signs out of this device, then goes to the home page", async () => {
    await expect(signOut()).rejects.toThrow("redirect:/");
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("requestSignInLink for accounts and invitations", () => {
  const requestLink = (values: Record<string, string>) =>
    requestSignInLink({ status: "idle" }, form({ email: "alice@example.com", ...values }));

  it("does not reveal that an address has no account", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { code: "otp_disabled" } });
    expect(await requestLink({})).toEqual({ status: "sent", email: "alice@example.com" });
  });

  it("creates the account with a valid invitation", async () => {
    rpc.mockResolvedValue({ data: [{ series_name: "Series" }], error: null });
    expect(await requestLink({ invitation_token: TOKEN })).toMatchObject({ status: "sent" });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "alice@example.com",
      options: {
        emailRedirectTo: `https://app.example.com/invitation/${TOKEN}/confirm`,
        data: { invitation_token: TOKEN },
      },
    });
  });

  it.each([TOKEN, "", "../../login"])("sends nothing with the invalid invitation %j", async (token) => {
    rpc.mockResolvedValue({ data: [], error: null });
    const state = await requestLink({ invitation_token: token });
    expect(state.message).toMatch(/n'est plus valable/);
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });
});

describe("confirmSignIn with an invitation", () => {
  const confirm = () =>
    confirmSignIn({ status: "idle" }, form({ token_hash: "hash", invitation_token: TOKEN }));

  it("joins the series, then goes to the home page", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(confirm()).rejects.toThrow(/^redirect:\/$/);
    expect(rpc).toHaveBeenCalledWith("join_series", { invitation_token: TOKEN });
  });

  it("goes back to the invitation when joining fails", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(confirm()).rejects.toThrow(`redirect:/invitation/${TOKEN}`);
  });

  it("does not join when the sign-in link is refused", async () => {
    auth.verifyOtp.mockResolvedValue({ error: new AuthApiError("", 403, "otp_expired") });
    expect(await confirm()).toMatchObject({ status: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("joinSeries", () => {
  const join = () => joinSeries({}, form({ invitation_token: TOKEN }));

  it("goes to the home page once joined", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(join()).rejects.toThrow("redirect:/");
  });

  it("explains a disabled link and a failure differently", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect((await join()).message).toMatch(/n'est plus valable/);
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect((await join()).message).toMatch(/Réessayez/);
  });
});
