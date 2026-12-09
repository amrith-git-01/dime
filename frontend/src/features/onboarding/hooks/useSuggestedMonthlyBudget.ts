/**
 * A monthly budget to offer on the budget screens while none is set. It used to come from the goal
 * step of profile setup, which is gone, so nothing is suggested for now (the callers treat
 * `undefined` as "no suggestion"). Kept as the one place a suggestion would come from.
 */
export function useSuggestedMonthlyBudget(): number | undefined {
  return undefined;
}
