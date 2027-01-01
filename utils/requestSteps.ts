/** Steps of the repair-request wizard, in order. */
export const REQUEST_STEP = {
  service: 0,
  device: 1,
  brand: 2,
  model: 3,
  issue: 4,
  details: 5,
  location: 6,
  review: 7,
} as const;

interface NextStepInput {
  current: number;
  /** completed[i] tells whether step i has everything it needs. */
  completed: boolean[];
  /** The customer came back from the review to change one answer. */
  isEditing: boolean;
  /** The device type was already picked on the home screen. */
  isDevicePreset: boolean;
}

/**
 * Where "Next" leads. After an edit the customer returns to the review, unless
 * the change cleared an answer. Editing the device walks through its type,
 * brand and model, since any of them may be the one to change.
 */
export const nextRequestStep = ({ current, completed, isEditing, isDevicePreset }: NextStepInput): number => {
  if (isEditing && current !== REQUEST_STEP.device && current !== REQUEST_STEP.brand) {
    const missing = completed.findIndex((done) => !done);
    return missing === -1 ? REQUEST_STEP.review : missing;
  }
  if (current === REQUEST_STEP.service && isDevicePreset && completed[REQUEST_STEP.device]) {
    return REQUEST_STEP.brand;
  }
  return Math.min(current + 1, REQUEST_STEP.review);
};
