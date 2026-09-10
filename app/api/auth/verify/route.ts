import { createVerifyHandler } from "@/lib/auth/verify";

export const runtime = "nodejs";

export const POST = createVerifyHandler();
