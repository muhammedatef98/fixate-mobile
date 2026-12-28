import { deviceIcon } from '../utils/deviceIcon';

test.each([
  ['keyboard', 'laptop'],
  ['other-gaming', 'gamepad-variant'],
  ['tablet-screen', 'tablet'],
  ['screen', 'cellphone'],
  [null, 'cellphone'],
])('icon for %s is %s', (serviceId, icon) => {
  expect(deviceIcon(serviceId)).toBe(icon);
});
