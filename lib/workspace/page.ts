import { notFound } from "next/navigation";
import { ZodError } from "zod";
import { WorkspaceAccessError } from "./service";
export async function recordOr404<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof ZodError) notFound();
    throw error;
  }
}
