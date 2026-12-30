import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

/** True when retrying may work: outage, network failure or rate limit. */
export function isTemporaryAuthError(error: AuthError) {
  return isAuthRetryableFetchError(error) || error.status === 429 || (error.status ?? 0) >= 500;
}
