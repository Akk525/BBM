"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { revokeDevice } from "@/lib/auth/devices";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { ProfileInputError, renameSelf } from "@/lib/members/profile";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

/** Thin adapters: both act only on the signed-in member, whatever the form says. */
async function perform(write: (memberId: string) => Promise<unknown>): Promise<FormResult> {
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) return { error: "You are signed out. Sign in again, then retry." };
    await write(session.memberId);
  } catch (error) {
    return {
      error: error instanceof ProfileInputError ? error.message : "Could not save this. Try again.",
    };
  }
  revalidatePath("/", "layout");
  return { success: true };
}

export async function renameAction(_: FormResult, form: FormData) {
  return perform((member) => renameSelf(member, text(form, "displayName")));
}
export async function revokeDeviceAction(_: FormResult, form: FormData) {
  return perform((member) => revokeDevice(member, text(form, "device")));
}
