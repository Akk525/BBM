/**
 * Creates the first administrator from a pending access request. See
 * docs/planning/deployment-readiness.md. Never asks for a private key or seed phrase.
 *
 *   pnpm admin:bootstrap 0xWALLET                      checks only, writes nothing
 *   pnpm admin:bootstrap 0xWALLET --confirm LAST6      creates the administrator
 */
import { BootstrapError, bootstrapAdministrator, previewBootstrap } from "@/lib/auth/bootstrap";

const USAGE = "Use: pnpm admin:bootstrap 0xWALLET [--confirm LAST_SIX_CHARACTERS]";

async function main(args: string[]) {
  const [address, flag, confirmation, ...rest] = args;
  // Arguments are never echoed: someone may paste a private key by mistake.
  if (!address || rest.length || (flag !== undefined && (flag !== "--confirm" || !confirmation)))
    throw new BootstrapError(USAGE);
  const preview = await previewBootstrap(address);
  const suffix = preview.address.slice(-6);
  if (confirmation === undefined) {
    console.log(`Name given:  ${JSON.stringify(preview.displayName)}`);
    console.log(`Wallet:      ${preview.address}`);
    console.log(`Requested:   ${preview.requestedAt.toISOString()}`);
    console.log(
      "Nothing was changed. The name is what the applicant typed, so confirm it with them.",
    );
    console.log(`To create this administrator, run it again with: --confirm ${suffix}`);
    return;
  }
  if (confirmation.toLowerCase() !== suffix)
    throw new BootstrapError("The confirmation does not match the wallet's last six characters.");
  const memberId = await bootstrapAdministrator(address);
  console.log(`First administrator created. Member ID: ${memberId}`);
  console.log("They can sign in now. Approve a second administrator next.");
}

main(process.argv.slice(2)).then(
  () => process.exit(0),
  (error: unknown) => {
    // Database errors can contain connection details, so only expected refusals are explained.
    console.error(
      error instanceof BootstrapError
        ? `Refused: ${error.message}`
        : "Failed. Nothing was changed. Check the database connection and settings.",
    );
    process.exit(1);
  },
);
