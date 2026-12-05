import { dimeApi } from "@/lib/api/dimeApi";
import { getDeviceIanaTimezone } from "@/utils/deviceTimezone";

import type { ScheduledTransactionsResponse } from "../types";

/** The user's scheduled transactions (dated after their today), soonest first. The stored timezone wins server-side. */
export async function fetchScheduledTransactions(): Promise<ScheduledTransactionsResponse> {
  const { data } = await dimeApi.get<ScheduledTransactionsResponse>(
    "/api/v1/transactions/scheduled",
    { params: { timezone: getDeviceIanaTimezone() } },
  );
  return data;
}
