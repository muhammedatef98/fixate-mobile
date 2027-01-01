import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import { useRouter, useSegments } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { logger } from '../utils/logger';
import { pushRoute } from '../utils/pushRoute';
import { getLastRole } from '../utils/rolePreference';

/** Screens shown before the app has settled on a signed-in home. */
const ENTRY_SCREENS = new Set([
  'role-selection', 'onboarding', 'login-otp', 'email-auth', 'technician-auth', 'courier-auth', 'auth',
]);

/**
 * Opens the screen a tapped push notification is about, both while the app is
 * running and when the tap is what launched it.
 */
export function usePushNavigation(): void {
  const response = Notifications.useLastNotificationResponse();
  const { user, loading } = useAuth();
  const router = useRouter();
  const first = (useSegments() as string[])[0];
  const handledId = useRef<string | null>(null);

  // On a cold start the entry screen redirects first; pushing before that
  // would have the redirect replace the screen we just opened.
  const isReady = !loading && !!user && !!first && !ENTRY_SCREENS.has(first);

  useEffect(() => {
    if (!response || !isReady) return;
    const { identifier, content } = response.notification.request;
    if (handledId.current === identifier) return;
    handledId.current = identifier;

    void getLastRole().then((role) => {
      try {
        Notifications.clearLastNotificationResponse();
        const route = pushRoute(content.data, role);
        if (route) router.push(route as any);
      } catch (e) {
        logger.warn('push navigation failed', e);
      }
    });
  }, [response, isReady, router]);
}
