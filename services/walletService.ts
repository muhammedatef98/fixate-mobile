import { supabase } from './supabaseClient';
import { logger } from '../utils/logger';

export type WalletEntryKind =
  | 'job_earning'
  | 'inspection_fee'
  | 'platform_commission'
  | 'platform_fees'
  | 'withdrawal'
  | 'adjustment';

export interface WalletEntry {
  id: string;
  technician_id: string;
  order_id?: string | null;
  amount: number; // signed; credits positive, debits negative
  kind: WalletEntryKind;
  description?: string | null;
  created_at: string;
}

export interface WithdrawalRequest {
  id: string;
  technician_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  method?: string | null;
  destination?: string | null;
  notes?: string | null;
  created_at: string;
}

/** Current wallet balance, or null when it could not be read. Never guess it. */
export const getWalletBalance = async (technicianId: string): Promise<number | null> => {
  if (!technicianId) return null;
  const { data, error } = await supabase
    .from('technician_wallet_balance')
    .select('balance')
    .eq('technician_id', technicianId)
    .maybeSingle();
  if (error) {
    logger.warn('getWalletBalance failed', error);
    return null;
  }
  // No row yet means no wallet entries.
  return Number(data?.balance ?? 0);
};

export const listWalletEntries = async (
  technicianId: string,
  limit = 50
): Promise<WalletEntry[]> => {
  try {
    const { data, error } = await supabase
      .from('technician_wallet_entries')
      .select('*')
      .eq('technician_id', technicianId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data as WalletEntry[];
  } catch (e) {
    logger.warn('listWalletEntries failed', e);
    return [];
  }
};

export const requestWithdrawal = async (
  technicianId: string,
  amount: number,
  method?: string,
  destination?: string,
  notes?: string
): Promise<WithdrawalRequest | { pendingBackend: true }> => {
  try {
    const { data, error } = await supabase
      .from('technician_withdrawals')
      .insert({
        technician_id: technicianId,
        amount,
        method,
        destination,
        notes,
      })
      .select()
      .single();
    if (error) {
      logger.warn('requestWithdrawal failed (backend pending)', error);
      return { pendingBackend: true };
    }
    return data as WithdrawalRequest;
  } catch (e) {
    logger.warn('requestWithdrawal error', e);
    return { pendingBackend: true };
  }
};

export const listWithdrawals = async (technicianId: string): Promise<WithdrawalRequest[]> => {
  try {
    const { data, error } = await supabase
      .from('technician_withdrawals')
      .select('*')
      .eq('technician_id', technicianId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error || !data) return [];
    return data as WithdrawalRequest[];
  } catch {
    return [];
  }
};
