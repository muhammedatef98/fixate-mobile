import { existsSync } from 'fs';
import { join } from 'path';
import { pushRoute } from '../utils/pushRoute';

const ID = '3f2b1c4d-1111-4222-8333-444455556666';

test('opens an order on the side of the app the user works in', () => {
  const data = { screen: 'order-details', orderId: ID };
  expect(pushRoute(data, 'customer')).toEqual({ pathname: '/order-details', params: { id: ID } });
  expect(pushRoute(data, 'technician')).toEqual({
    pathname: '/(technician)/manage-order',
    params: { id: ID },
  });
});

test('ignores unknown screens and malformed ids', () => {
  expect(pushRoute(undefined, null)).toBeNull();
  expect(pushRoute({ screen: 'admin-users' }, 'customer')).toBeNull();
  expect(pushRoute({ screen: 'order-details' }, 'customer')).toBeNull();
  expect(pushRoute({ screen: 'chat', orderId: '../admin' }, 'customer')).toBeNull();
});

test('every payload the app sends points at a screen that exists', () => {
  const ids = { orderId: ID, taskId: ID, id: ID };
  const screens = [
    'order-details', 'chat', 'order-offers', 'available-orders', 'courier-chat',
    'market-detail', 'offers', 'profile', 'support-thread',
  ];
  for (const role of ['customer', 'technician', 'courier'] as const) {
    for (const screen of screens) {
      const route = pushRoute({ screen, ...ids }, role);
      expect(route).not.toBeNull();
      expect(existsSync(join(__dirname, '..', 'app', `${route!.pathname}.tsx`))).toBe(true);
    }
  }
});
