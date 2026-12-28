/** The one that earns more, by its margin over the sale, and by how many points it beats the next one. */
export function compare<One extends { name: string; margin_bp: number }>(some: One[]): { best: One; points: number } | undefined {
  const [best, next] = [...some].sort((one, other) => other.margin_bp - one.margin_bp);
  if (!best || !next) return undefined;
  // As people read them, with one decimal. Two that show the same: none of them wins.
  const points = (Math.round(best.margin_bp / 10) - Math.round(next.margin_bp / 10)) / 10;
  return points > 0 ? { best, points } : undefined;
}
