import type { AppRole } from './rolePreference';

export interface PushRoute {
  pathname: string;
  params?: Record<string, string>;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asId = (value: unknown): string | null =>
  typeof value === 'string' && ID.test(value) ? value : null;

/**
 * Where tapping a push notification should land. The payload only ever selects
 * from this fixed list; anything unknown or malformed returns null and the app
 * simply opens where it was. Access is still decided by each screen and by RLS.
 */
export const pushRoute = (
  data: Record<string, unknown> | null | undefined,
  role: AppRole | null
): PushRoute | null => {
  if (!data) return null;
  const orderId = asId(data.orderId);

  switch (data.screen) {
    case 'order-details':
      if (!orderId) return null;
      if (role === 'technician') {
        return { pathname: '/(technician)/manage-order', params: { id: orderId } };
      }
      return { pathname: '/order-details', params: { id: orderId } };
    case 'chat':
      return orderId ? { pathname: '/chat/[id]', params: { id: orderId } } : null;
    case 'order-offers':
      return orderId ? { pathname: '/order-offers', params: { orderId } } : null;
    case 'available-orders':
      return { pathname: '/(technician)/available-orders' };
    case 'courier-chat': {
      const taskId = asId(data.taskId);
      if (!taskId) return null;
      const params: Record<string, string> = { taskId };
      if (typeof data.thread === 'string') params.thread = data.thread;
      return { pathname: '/courier-chat/[taskId]', params };
    }
    case 'market-detail': {
      const id = asId(data.id);
      return id ? { pathname: '/market-detail', params: { id } } : null;
    }
    case 'offers':
      return { pathname: '/(customer)/offers' };
    case 'profile':
      return { pathname: role === 'technician' ? '/(technician)/profile' : '/(customer)/profile' };
    case 'support-thread':
      return { pathname: '/admin-support' };
    default:
      return null;
  }
};
