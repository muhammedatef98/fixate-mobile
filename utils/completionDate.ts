/** Add to an orders select so completionDate() can read the real date. */
export const COMPLETION_TIMELINE_SELECT = 'order_timeline(status, created_at)';

export interface CompletableOrder {
  created_at?: string;
  updated_at?: string | null;
  /** Status history; load it with COMPLETION_TIMELINE_SELECT. */
  order_timeline?: { status: string; created_at: string }[] | null;
}

/**
 * When the order was completed. `updated_at` is only a fallback: any later
 * edit moves it, which would restart warranties and shift earnings periods.
 */
export function completionDate(order: CompletableOrder): string | null {
  const completed = (order.order_timeline ?? [])
    .filter((event) => event.status === 'completed')
    .map((event) => event.created_at)
    .sort();
  return completed[completed.length - 1] ?? order.updated_at ?? order.created_at ?? null;
}
