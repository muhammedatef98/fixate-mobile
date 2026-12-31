import { technicianNextStep, technicianStepIndex, technicianSteps } from '../utils/technicianOrderSteps';

describe('technicianNextStep', () => {
  test.each([
    ['accepted', 'picking_up'],
    ['picking_up', 'diagnosing'],
    ['diagnosing', 'repairing'],
    ['waiting_parts', 'repairing'],
    ['repairing', 'testing'],
    ['testing', 'delivering'],
    ['delivering', 'completed'],
  ])('pickup order: %s is followed by %s', (status, next) => {
    expect(technicianNextStep(status, 'pickup')).toBe(next);
  });

  test('skips collecting and returning the device when it does not travel', () => {
    expect(technicianNextStep('accepted', 'mobile')).toBe('diagnosing');
    expect(technicianNextStep('testing', 'drop_off')).toBe('completed');
    expect(technicianSteps('mobile')).not.toContain('delivering');
  });

  test('still moves forward from a travel status on a job without transport', () => {
    expect(technicianNextStep('picking_up', 'mobile')).toBe('diagnosing');
    expect(technicianNextStep('delivering', 'mobile')).toBe('completed');
  });

  test.each(['completed', 'cancelled', 'rejected', 'pending', 'awaiting_payment'])('has no next step for %s', (status) => {
    expect(technicianNextStep(status, 'pickup')).toBeNull();
  });

  test('waiting for parts sits at the diagnosing step', () => {
    expect(technicianStepIndex('waiting_parts', 'pickup')).toBe(technicianStepIndex('diagnosing', 'pickup'));
  });
});
