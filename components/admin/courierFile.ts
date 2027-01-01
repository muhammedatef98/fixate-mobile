import type { CourierStatus } from '../../services/moderationService';

export interface AdminCourierRow {
  id: string;
  user_id: string;
  city: string | null;
  vehicle_type: string | null;
  id_number: string | null;
  driver_license_number?: string | null;
  vehicle_registration_number?: string | null;
  license_image_url?: string | null;
  registration_image_url?: string | null;
  id_image_url?: string | null;
  selfie_url?: string | null;
  challenge_text?: string | null;
  verification_status: string;
  verification_notes: string | null;
  courier_status: string;
  admin_notes?: string | null;
  available?: boolean;
  total_deliveries: number;
  verified_at?: string | null;
  created_at: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
}

export const VERIFICATION_LABELS: Record<string, { ar: string; en: string; color: string }> = {
  submitted: { ar: 'بانتظار المراجعة', en: 'Awaiting review', color: '#F59E0B' },
  pending: { ar: 'بانتظار المراجعة', en: 'Awaiting review', color: '#F59E0B' },
  approved: { ar: 'معتمد', en: 'Approved', color: '#10B981' },
  rejected: { ar: 'مرفوض', en: 'Rejected', color: '#EF4444' },
  changes_requested: { ar: 'مطلوب تعديل', en: 'Changes requested', color: '#3B82F6' },
};

// Lifecycle mirrors the technician screen minus 'under_review' — the couriers
// table doesn't allow it.
export const LIFECYCLE: { id: CourierStatus; ar: string; en: string; color: string }[] = [
  { id: 'active', ar: 'نشط', en: 'Active', color: '#16A34A' },
  { id: 'suspended', ar: 'موقوف', en: 'Suspended', color: '#F59E0B' },
  { id: 'excluded', ar: 'مستبعد', en: 'Excluded', color: '#DC2626' },
];

export const VEHICLE_LABELS: Record<string, { ar: string; en: string }> = {
  car: { ar: 'سيارة', en: 'Car' },
  motorcycle: { ar: 'دراجة نارية', en: 'Motorcycle' },
  van: { ar: 'فان', en: 'Van' },
};
