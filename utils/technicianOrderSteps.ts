import type { OrderStatus } from '../types/order';

const FULL_STEPS: OrderStatus[] = [
  'accepted', 'picking_up', 'diagnosing', 'repairing', 'testing', 'delivering', 'completed',
];

// The device never travels on these, so collecting and returning it are not steps.
const NO_TRANSPORT = ['mobile', 'on_site', 'personal_handoff', 'handoff', 'drop_off'];

export const technicianSteps = (fulfillment?: string | null): OrderStatus[] =>
  NO_TRANSPORT.includes(fulfillment ?? '')
    ? FULL_STEPS.filter((s) => s !== 'picking_up' && s !== 'delivering')
    : FULL_STEPS;

/** Position of a status in the job, or -1 when it isn't part of one (cancelled, pending…). */
export const technicianStepIndex = (status: string, fulfillment?: string | null): number => {
  const steps = technicianSteps(fulfillment);
  // Waiting for parts is a pause between diagnosing and repairing, not a step.
  const direct = steps.indexOf((status === 'waiting_parts' ? 'diagnosing' : status) as OrderStatus);
  if (direct >= 0) return direct;
  // A travel status on a job without transport: count it as the step before it.
  const full = FULL_STEPS.indexOf(status as OrderStatus);
  return full > 0 ? steps.indexOf(FULL_STEPS[full - 1]) : -1;
};

/** The step a technician normally takes next, or null when the job isn't running. */
export const technicianNextStep = (status: string, fulfillment?: string | null): OrderStatus | null => {
  const index = technicianStepIndex(status, fulfillment);
  return index < 0 ? null : technicianSteps(fulfillment)[index + 1] ?? null;
};
