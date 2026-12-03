import { useQuery } from "@tanstack/react-query";

import { useSessionUserId } from "@/hooks/useSessionUserId";
import { keepPreviousDataForUser } from "@/lib/keepPreviousDataForUser";
import { TRANSACTIONS_QUERY_STALE_MS } from "@/lib/queryDefaults";

import { fetchScheduledTransactions } from "../api/scheduledApi";
import { transactionsQueryKeys } from "../queryKeys";

/** The user's scheduled transactions (dated ahead; they count nowhere until their day). Lives in its own cache entry, never in month lists. */
export function useScheduledTransactionsQuery(options?: { enabled?: boolean }) {
  const { userId } = useSessionUserId();

  return useQuery({
    queryKey: transactionsQueryKeys.scheduled(userId),
    queryFn: fetchScheduledTransactions,
    enabled: (options?.enabled ?? true) && Boolean(userId),
    staleTime: TRANSACTIONS_QUERY_STALE_MS,
    placeholderData: keepPreviousDataForUser(userId),
  });
}
