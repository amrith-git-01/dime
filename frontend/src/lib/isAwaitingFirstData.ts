/**
 * True while a query has nothing to show yet and its first answer is on the way. A query that is
 * disabled, paused offline or already in the error state is not awaited: nothing is coming that a
 * screen could usefully wait for. One that is retrying after a failure still is (it reports
 * `fetching` with no data), so a caller needs its own cap, as Home's first paint has.
 */
export function isAwaitingFirstData(query: {
  isPending: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
}): boolean {
  return query.isPending && query.fetchStatus === "fetching";
}
