import { createAccessRequestHandler } from "@/lib/auth/access-request-submit";

export const runtime = "nodejs";
export const POST = createAccessRequestHandler();
