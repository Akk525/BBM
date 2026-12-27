/** Removes expired sign-in records, then exits. Safe to repeat. Use: pnpm sweep:auth */
import { sweepExpiredAuth } from "@/lib/auth/sweep";

sweepExpiredAuth().then(
  (result) => {
    console.log(JSON.stringify({ job: "sweep-auth", ...result }));
    process.exit(0);
  },
  () => {
    // Database errors can contain connection details.
    console.error(JSON.stringify({ job: "sweep-auth", error: "failed" }));
    process.exit(1);
  },
);
