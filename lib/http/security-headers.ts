/** Runs in middleware, outside the Node runtime: keep this file free of Node imports. */

/** SHA-256 of THEME_INIT_SCRIPT, the one inline script we write. A test fails if they differ. */
export const THEME_SCRIPT_HASH = "sha256-A75/5/I1xbWulZYf03Hf7JOXUxbwqxxooGcsZliAGHc=";

/**
 * Coinbase Wallet's relay, used when a phone wallet connects. Its other mode opens a window, which
 * needs no entry here. Browser-extension wallets run outside the page's policy.
 */
const WALLET_CONNECT = ["https://www.walletlink.org", "wss://www.walletlink.org"];

/**
 * The enforced policy. Scripts need this response's nonce. Inline styles stay allowed because Radix
 * dialogs and the Coinbase Wallet screen add them while running.
 */
export function contentSecurityPolicy(nonce: string, origin: URL, development: boolean): string {
  const secure = origin.protocol === "https:";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      `'${THEME_SCRIPT_HASH}'`,
      // React's development build rebuilds server stack traces with eval.
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...WALLET_CONNECT, ...(development ? [`ws://${origin.host}`] : [])],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    ...(secure ? { "upgrade-insecure-requests": [] } : {}),
  };
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}

/** A year, for this exact host only: the domain's other hosts are not ours to decide. */
export function strictTransportSecurity(origin: URL): string | null {
  const local = origin.hostname === "localhost" || origin.hostname === "127.0.0.1";
  return origin.protocol === "https:" && !local ? "max-age=31536000" : null;
}
