import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';
import { ISSUES } from '../constants/repairData';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const ICON_BY_DEVICE: Record<string, IconName> = {
  phone: 'cellphone',
  laptop: 'laptop',
  tablet: 'tablet',
  watch: 'watch',
  gaming: 'gamepad-variant',
  tv: 'television',
  printer: 'printer',
  headphones: 'headphones',
};

/** Icon for an order's device, found from its repair (`service_id`). */
export const deviceIcon = (serviceId?: string | null): IconName => {
  const issue = ISSUES.find((item) => item.id === serviceId);
  if (!issue) return 'cellphone';
  return ICON_BY_DEVICE[issue.deviceType ?? ''] ?? 'devices';
};
