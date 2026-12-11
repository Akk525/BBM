export function filterDestinations<T extends { label: string }>(
  destinations: T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return destinations;
  return destinations.filter((entry) => entry.label.toLowerCase().includes(needle));
}

export function moveIndex(current: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (current + delta + length) % length;
}
