import { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { logger } from '../utils/logger';

/** Menu path → how many items wait for the admin there. */
export type PendingCounts = Record<string, number>;

const REFRESH_EVERY_MS = 60_000;

const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });

const load = async (isFullAdmin: boolean): Promise<PendingCounts> => {
  const queries = {
    '/admin-support': head('support_threads').eq('unread_for_admin', true),
    ...(isFullAdmin && {
      '/admin-verifications': head('technicians').is('deleted_at', null).eq('verification_status', 'submitted'),
      '/admin-couriers': head('couriers').in('verification_status', ['submitted', 'pending']),
      '/admin-user-verifications': head('user_verifications').eq('status', 'pending'),
      '/admin-market': head('market_listings').eq('status', 'pending'),
    }),
  };
  const entries = await Promise.all(
    Object.entries(queries).map(async ([path, query]) => {
      const { count, error } = await query;
      if (error) logger.warn(`pending count failed: ${path}`, error);
      return [path, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries);
};

/** Waiting work, read again on every page change and once a minute while the page is visible. */
export const usePendingCounts = (isEnabled: boolean, isFullAdmin: boolean, pathname: string): PendingCounts => {
  const [counts, setCounts] = useState<PendingCounts>({});

  useEffect(() => {
    if (!isEnabled) {
      setCounts({});
      return undefined;
    }
    let isCurrent = true;
    const refresh = () => {
      if (document.hidden) return;
      load(isFullAdmin)
        .then((next) => isCurrent && setCounts(next))
        .catch((e) => logger.warn('pending counts failed', e));
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_EVERY_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      isCurrent = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isEnabled, isFullAdmin, pathname]);

  return counts;
};
