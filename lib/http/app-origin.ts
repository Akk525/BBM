/** Plain HTTP is accepted only here: the traffic never leaves the machine. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);
const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Validates APP_ORIGIN, the one public origin people use. It must already be canonical, exactly as
 * a browser reports `location.origin`: lowercase, no path or trailing slash, and no default port.
 * Hosted origins require HTTPS. Throws rather than repairing a value, so a mistake stops the server.
 */
export function parseAppOrigin(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("must be an absolute origin such as https://workspace.example.com");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("must use https, or http on localhost");
  if (value !== url.origin)
    throw new Error(
      "must be only a scheme, host and non-default port, in lowercase with no trailing slash",
    );
  if (!HOSTNAME.test(url.hostname)) throw new Error("must name one exact host");
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname))
    throw new Error("must use https unless the host is localhost or 127.0.0.1");
  return url;
}
