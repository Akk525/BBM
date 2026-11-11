"use client";
import { createContext } from "react";

/** Lets existing submit buttons report server-action completion to their dialog. */
export const FormDialogPendingContext = createContext<
  ((pending: boolean, closeOnComplete?: boolean) => void) | null
>(null);
