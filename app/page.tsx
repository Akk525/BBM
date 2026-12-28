import { LoadingScreen } from "@/app/components/loading-screen";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { Suspense } from "react";
import Home from "./home";

/**
 * Checks the session before anything is sent, so a signed-out visitor gets a real redirect. A
 * loading.tsx here would start the response first, for this page and every page without its own.
 */
export default async function Page() {
  await requirePagePrincipal();
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Home />
    </Suspense>
  );
}
