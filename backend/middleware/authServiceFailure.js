// Supabase reports a failure to REACH it (a dropped connection, a timeout,
// its own 5xx answer or a Cloudflare 52x page) as an ordinary error result.
// Such an error says nothing about the email, password or token, so it must
// never be answered as "wrong password" or "session expired": that sent
// people back to the sign-in page, or made them type a correct password
// again, whenever this PC's connection to Supabase dropped a request.
//
// Supabase Auth: AuthRetryableFetchError, status 0 (no answer at all) or a
// status of 500 and above. The database client (PostgREST) answers a
// network failure with status 0.

export function isAuthServiceFailure(error) {
  if (!error) {
    return false;
  }
  if (error.name === 'AuthRetryableFetchError') {
    return true;
  }
  return typeof error.status === 'number' && (error.status === 0 || error.status >= 500);
}

export function isDatabaseServiceFailure(result) {
  return Boolean(result?.error) &&
    typeof result.status === 'number' &&
    (result.status === 0 || result.status >= 500);
}

export const RETRY_DELAY_MS = 300;
// A first try that failed within this time is tried once more (a dropped
// connection fails at once). A slow failure (a connect timeout takes about
// 10 s) is not, so nobody waits for two timeouts.
export const RETRY_WITHIN_MS = 5_000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Calls call() and, when its result is a service failure that came quickly,
// once more. Only for reads and sign-ins that are safe to repeat.
export async function withOneRetry(call, isFailure, { now = Date.now, sleep = wait } = {}) {
  const startedAt = now();
  const first = await call();
  if (!isFailure(first) || now() - startedAt > RETRY_WITHIN_MS) {
    return first;
  }
  await sleep(RETRY_DELAY_MS);
  return call();
}
