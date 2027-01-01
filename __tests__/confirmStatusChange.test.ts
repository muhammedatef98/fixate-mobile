import { Alert } from 'react-native';
import { confirmAcceptTask, confirmDeliveryStep, confirmStatusChange } from '../utils/confirmStatusChange';

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const lastCall = () => alertSpy.mock.calls[alertSpy.mock.calls.length - 1];

test('names the new status and resolves true on confirm', async () => {
  const answer = confirmStatusChange('بدء الإصلاح', true);
  const [, message, buttons] = lastCall();
  expect(message).toContain('بدء الإصلاح');
  buttons?.[1].onPress?.();
  await expect(answer).resolves.toBe(true);
});

test('resolves false on cancel', async () => {
  const answer = confirmStatusChange('Repairing', false);
  lastCall()[2]?.[0].onPress?.();
  await expect(answer).resolves.toBe(false);
});

test('resolves false when dismissed without an answer', async () => {
  const answer = confirmStatusChange('Repairing', false);
  lastCall()[3]?.onDismiss?.();
  await expect(answer).resolves.toBe(false);
});

test('names the delivery step and resolves true on confirm', async () => {
  const answer = confirmDeliveryStep('Picked up', false);
  const [, message, buttons] = lastCall();
  expect(message).toContain('Picked up');
  buttons?.[1].onPress?.();
  await expect(answer).resolves.toBe(true);
});

test('does not accept a task when the courier cancels', async () => {
  const answer = confirmAcceptTask(true);
  lastCall()[2]?.[0].onPress?.();
  await expect(answer).resolves.toBe(false);
});
