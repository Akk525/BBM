import { Door, DoorSteps } from "@/app/components/door";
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
    <Door>
      {submitted ? (
        <>
          <h2>Request received</h2>
          <p>An administrator can review your request. Sign in again after approval.</p>
          <Link className="button button-primary" href="/login">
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
            <button className="button button-primary" type="submit">
              Send request
            </button>
          </form>
        </>
      ) : (
        <>
          <h2>Verify your wallet first</h2>
          <p>Your access request link has expired. Sign in with your wallet to request access.</p>
          <Link className="button button-primary" href="/login">
            Back to sign in
          </Link>
        </>
      )}
      <DoorSteps current={submitted ? 3 : state ? 2 : 1} />
    </Door>
  );
}
