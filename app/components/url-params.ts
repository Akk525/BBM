export function withParams(search: string, changes: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** A repeated query parameter arrives as a list; pages treat it as absent. */
export const single = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : undefined;
