import { Suspense } from "react";
import { LoginExperience } from "./login-experience";

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="login-shell" aria-busy="true" />}>
      <LoginExperience devBypassEnabled={process.env.NODE_ENV === "development"} />
    </Suspense>
  );
}
