/** Validates configuration when the server starts, so a misconfigured deployment never serves. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      await import("@/lib/env");
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Invalid configuration.");
      process.exit(1);
    }
  }
}
