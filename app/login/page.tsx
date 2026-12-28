import { signInDestination } from "@/lib/http/origin";
import { LoginExperience } from "./login-experience";

export default async function LoginPage({
  searchParams,
}: { searchParams: Promise<{ next?: string | string[] }> }) {
  return (
    <LoginExperience
      destination={signInDestination((await searchParams).next)}
      devBypassEnabled={process.env.NODE_ENV === "development"}
    />
  );
}
