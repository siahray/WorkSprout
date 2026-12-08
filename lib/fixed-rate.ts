// A project priced at a flat fee is never billed by the hour — its tracked
// time is for insight only and stays non-billable.
export function isFixedRateProject(
  project: { fixed_rate?: number | string | null } | null | undefined,
): boolean {
  return Number(project?.fixed_rate ?? 0) > 0
}
