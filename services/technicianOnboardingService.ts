import { supabase } from './supabaseClient';
import { decode } from 'base64-arraybuffer';
// `/legacy` path: same readAsStringAsync without the v19 deprecation warning.
import { readAsStringAsync } from 'expo-file-system/legacy';
import { logger } from '../utils/logger';
import { validateSaudiId, validateSaudiIban, validatePhone, normalizeSaudiPhone } from '../utils/validation';

export interface TechnicianOnboardingPayload {
  userId: string;
  fullName: string;
  phone: string;
  nationalId: string;
  city: string;
  specialties: string[];
  yearsOfExperience: number;
  bio: string;
  iban: string;
  idDocumentUri?: string;
  certificateUri?: string;
}

export const uploadDoc = async (userId: string, uri: string, kind: 'id' | 'cert'): Promise<string> => {
  const ext = uri.split('.').pop()?.toLowerCase() ?? 'jpg';
  const path = `${userId}/${kind}-${Date.now()}.${ext}`;
  // Read the local file as base64 and upload an ArrayBuffer, matching
  // storageService.uploadOne. The previous fetch(file://).blob() approach
  // doesn't survive React Native's fetch: the Blob body arrives empty and
  // Storage rejects it with 400 "No content provided" (and on some devices
  // the local fetch itself throws "Network request failed"), which surfaced
  // to users as a bogus "check your internet" error.
  const base64 = await readAsStringAsync(uri, { encoding: 'base64' });
  const fileBytes = decode(base64);
  const contentType = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';
  const { error } = await supabase.storage
    .from('technician-docs')
    // upsert:false because the filename has Date.now() so it's already
    // unique. With upsert:true Supabase Storage demands BOTH an INSERT and
    // an UPDATE policy on the bucket folder, and we only have INSERT — that
    // mismatch produced "ليس لديك صلاحية" (RLS denial) when submitting.
    .upload(path, fileBytes, { contentType, upsert: false });
  if (error) throw error;
  return path;
};

export const submitTechnicianApplication = async (
  payload: TechnicianOnboardingPayload
): Promise<void> => {
  if (!payload.fullName.trim()) throw new Error('الاسم الكامل مطلوب');
  if (!validatePhone(payload.phone)) throw new Error('رقم الجوال غير صحيح');
  const idCheck = validateSaudiId(payload.nationalId);
  if (!idCheck.valid) throw new Error(idCheck.message);
  const ibanCheck = validateSaudiIban(payload.iban);
  if (!ibanCheck.valid) throw new Error(ibanCheck.message);
  const cleanSpecialties = payload.specialties.map((s) => s.trim()).filter(Boolean);
  if (cleanSpecialties.length === 0) throw new Error('التخصّص مطلوب');
  if (payload.yearsOfExperience < 0 || payload.yearsOfExperience > 60) throw new Error('سنوات الخبرة غير منطقية');
  if (!payload.idDocumentUri) throw new Error('صورة الهوية مطلوبة');

  try {
    const idDocPath = await uploadDoc(payload.userId, payload.idDocumentUri, 'id');
    let certPath: string | undefined;
    if (payload.certificateUri) {
      certPath = await uploadDoc(payload.userId, payload.certificateUri, 'cert');
    }

    // Match the actual technicians schema:
    //   specialization is text[], not a singular text "specialty"
    //   available is the bool, not is_available
    //   total_jobs is the counter, not completed_jobs
    const { error } = await supabase.from('technicians').upsert(
      {
        user_id: payload.userId,
        full_name: payload.fullName.trim(),
        phone: normalizeSaudiPhone(payload.phone),
        specialization: cleanSpecialties,
        years_of_experience: payload.yearsOfExperience,
        national_id: idCheck.valid ? payload.nationalId.replace(/\D/g, '') : payload.nationalId,
        id_document_url: idDocPath,
        certificate_url: certPath,
        iban: payload.iban.replace(/\s/g, '').toUpperCase(),
        city: payload.city.trim(),
        bio: payload.bio.trim(),
        available: false,
        total_jobs: 0,
        rating: 0,
        verification_status: 'submitted',
        // Clear any prior review note so a resubmission starts clean — the
        // "changes requested" / rejection reason no longer applies once the
        // technician has corrected and resent the application.
        verification_notes: null,
      },
      { onConflict: 'user_id' }
    );
    if (error) throw error;

    // users.role is server-guarded: the DB switches it when an admin approves.
    const { error: nameError } = await supabase
      .from('users')
      .update({ name: payload.fullName.trim() })
      .eq('id', payload.userId);
    if (nameError) logger.warn('technician name update failed', nameError);
  } catch (error: any) {
    logger.error('submitTechnicianApplication error', error);
    throw error;
  }
};

export const getMyTechnicianProfile = async (userId: string) => {
  const { data, error } = await supabase
    .from('technicians')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
};
