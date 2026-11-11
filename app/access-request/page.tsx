import { ThemeSelector } from "@/app/components/theme-selector";
import { AUTH_STATE_COOKIE_NAME, decodeAuthState } from "@/lib/auth/state-cookie";
import { cookies } from "next/headers";
import Link from "next/link";

export default async function AccessRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ submitted?: string }>;
}) {
  const state = decodeAuthState((await cookies()).get(AUTH_STATE_COOKIE_NAME)?.value ?? "");
  const submitted = (await searchParams).submitted === "1";

  return (
    <main className="login-shell">
      <section className="login-context" aria-labelledby="access-context-title">
        <div className="public-header">
          <p className="wordmark">BoilerBlockchain</p>
          <ThemeSelector />
        </div>
        <div className="context-copy">
          <h1 id="access-context-title">Join the work.</h1>
          <p>Tell an administrator who you are and how to reach you.</p>
        </div>
      </section>
      <section className="login-action">
        <div className="login-panel access-request-panel">
          {submitted ? (
            <>
              <h2>Request received</h2>
              <p>An administrator can review your request. Sign in again after approval.</p>
              <Link className="secondary-link" href="/login">
                Back to sign in
              </Link>
            </>
          ) : state ? (
            <>
              <h2>Request access</h2>
              <p>
                Verified wallet: <code>{state.address}</code>
              </p>
              <form action="/api/auth/access-request" method="post" className="access-request-form">
                <label>
                  Your name
                  <input name="displayName" required maxLength={120} autoComplete="name" />
                </label>
                <label>
                  Email or other contact
                  <input name="contact" required maxLength={255} autoComplete="email" />
                </label>
                <label>
                  Why do you need access? (optional)
                  <textarea name="message" maxLength={2000} rows={4} />
                </label>
                <button className="primary-button" type="submit">
                  Send request
                </button>
              </form>
            </>
          ) : (
            <>
              <h2>Verify your wallet first</h2>
              <p>
                Your access request link has expired. Sign in with your wallet to request access.
              </p>
              <Link className="secondary-link" href="/login">
                Back to sign in
              </Link>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
