// Numbers the pipeline decides with. Kept in code, never asked of the model.

/** Median of the values; null when there are none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** views ÷ median, to 2 decimals; null when there's no usable median. */
export function multiple(views: number, of: number | null): number | null {
  if (of === null || of <= 0) return null;
  return Math.round((views / of) * 100) / 100;
}
