const { version } = require('./package.json');

const API_BASE = 'https://api.obsignus.com/v1';
const USER_AGENT = `zapier-obsignus/${version}`;

const PRICING_URL = 'https://obsignus.com/pricing/';
const KEYS_URL = 'https://obsignus.com/dashboard/';
const SUPPORT = 'contact@obsignus.com';

// Zapier retries a throttled run after this delay when Obsignus sends no Retry-After.
const DEFAULT_RETRY_AFTER_SECONDS = 30;

const isApiUrl = (url) => typeof url === 'string' && url.startsWith(`${API_BASE}/`);

function includeApiKey(request, z, bundle) {
  // The same client downloads the user's files from other hosts: the key never goes there.
  if (!isApiUrl(request.url)) return request;
  if (bundle.authData && bundle.authData.apiKey) {
    request.headers.Authorization = `Bearer ${bundle.authData.apiKey}`;
  }
  request.headers['User-Agent'] = USER_AGENT;
  // Obsignus answers 429 both for the rate limit and for the daily limit of a test key.
  // Zapier's core would retry both; apiError() below tells them apart.
  request.throwForThrottlingEarly = false;
  return request;
}

// A table entry for a value from the API, never a property every object inherits.
const own = (table, key) => (key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined);

// The pricing page the API names in a refusal, when it is one of Obsignus.
const pricing = (body) =>
  body && typeof body.pricing_url === 'string' && /^https:\/\/obsignus\.com\//.test(body.pricing_url)
    ? body.pricing_url
    : PRICING_URL;

const NOTHING_COUNTED = 'Nothing was counted: replay this run in a few minutes.';

// Messages for the codes Obsignus returns in the `error` field, as text or built from the
// response body. Halted: the problem is this file or this run, the Zap stays on. Failed:
// the account needs the user's attention.
const HALTED = {
  file_empty: 'The file is empty: there is nothing to time-stamp.',
  file_too_large: 'The file is larger than the 25 MB Obsignus accepts.',
  pdf_unreadable: 'Obsignus cannot read this PDF: it may be damaged or incomplete.',
  pdf_encrypted:
    'This PDF is protected with a password: the time stamps inside it cannot be read. Verify its .asics envelope instead, or the PDF with its .tsr proof.',
  signature_unreadable: 'The time-stamp proof cannot be read: map the .tsr file as it was received.',
  signature_missing: 'Map the time-stamp proof in the Proof field.',
  unsupported_digest_algorithm: 'This proof covers a hash other than SHA-256: it cannot be checked with the hash of the file.',
  container_unreadable: 'This file does not open as an .asics envelope: map the envelope as it was received.',
  container_too_large: 'The file in this envelope is larger than the 25 MB Obsignus verifies.',
  invalid_lang: 'The attestation language must be English (en) or French (fr).',
  test_daily_limit: (body) =>
    `This test key has made all its test time stamps for today${Number.isInteger(body.limit) ? ` (${body.limit} a day)` : ''}. It can time-stamp again after midnight UTC${typeof body.reset_at === 'string' ? ` (${body.reset_at})` : ''}.`,
};

const FAILED = {
  no_seals_left: (body) => `The Obsignus account of this API key has no time stamp left. Buy a pack to continue: ${pricing(body)}`,
  trial_exhausted: (body) => `The free time stamps of this Obsignus account are used up. Buy a pack to continue: ${pricing(body)}`,
  trial_expired: (body) => `The free time stamps of this Obsignus account have expired. Buy a pack to continue: ${pricing(body)}`,
  timestamp_unavailable: `The time-stamping service is temporarily unavailable. ${NOTHING_COUNTED}`,
  service_unavailable: `Obsignus is temporarily unavailable. ${NOTHING_COUNTED}`,
  internal_error: `Obsignus had an internal error. Nothing was counted: replay this run, and if it happens again, write to ${SUPPORT}.`,
  not_found: 'This Obsignus action is not available. Try again later.',
};

function retryAfterSeconds(headers, body) {
  const seconds = Number((headers && headers.get && headers.get('retry-after')) ?? (body && body.retry_after));
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : DEFAULT_RETRY_AFTER_SECONDS;
}

/**
 * The Zapier error for a failed Obsignus response (status, JSON body, headers). An action
 * can word the message of a halting code itself (`messages`).
 */
function apiError(z, bundle, status, body, headers, messages = {}) {
  const code = body && typeof body.error === 'string' ? body.error : undefined;
  const text = (entry) => (typeof entry === 'function' ? entry(body || {}) : entry);

  if (status === 401 || code === 'invalid_api_key' || code === 'missing_api_key') {
    const message = `Your Obsignus API key is invalid or has been revoked. Create a key in the API tab of your Obsignus dashboard (${KEYS_URL}) and reconnect.`;
    return bundle.meta && bundle.meta.isTestingAuth
      ? new z.errors.Error(message, 'Unauthorized', 401)
      : new z.errors.ExpiredAuthError(message);
  }
  if (code === 'rate_limited') {
    return new z.errors.ThrottledError(
      'Obsignus accepts 10 requests per second per API key. Zapier retries this run automatically.',
      retryAfterSeconds(headers, body),
    );
  }
  const halted = own(messages, code) || own(HALTED, code);
  if (halted) return new z.errors.HaltedError(text(halted));
  if (own(FAILED, code)) return new z.errors.Error(text(FAILED[code]), code, status);
  if (status >= 500) {
    return new z.errors.Error(`Obsignus is temporarily unavailable. ${NOTHING_COUNTED}`, code || 'ServerError', status);
  }
  const said = body && typeof body.message === 'string' && body.message.trim() ? ` ${body.message.trim().slice(0, 300)}` : '';
  return new z.errors.Error(
    code ? `Obsignus refused the request (${code}).${said}` : `Obsignus returned HTTP ${status}.`,
    code || 'ApiError',
    status,
  );
}

// Requests made with skipThrowForStatus handle their own errors (the actions); this
// covers the others, such as the connection test.
function handleErrors(response, z, bundle) {
  if (response.status < 400 || !isApiUrl(response.request && response.request.url)) return response;
  if (response.request && response.request.skipThrowForStatus) return response;
  let body;
  try {
    body = response.data !== undefined ? response.data : JSON.parse(response.content);
  } catch {
    body = undefined;
  }
  throw apiError(z, bundle, response.status, body, response.headers);
}

module.exports = { API_BASE, USER_AGENT, KEYS_URL, includeApiKey, handleErrors, apiError, isApiUrl };
