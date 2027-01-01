import QRCode from 'qrcode';
import { supabase } from './supabaseClient';
import { logger } from '../utils/logger';

/**
 * The authenticator-app step for admins. The database decides what is needed
 * (my_second_step) and refuses admin work without it; this only asks.
 *   none: not staff · setup: should add an app · required: must add one
 *   code: has one, must type its code · ok: done
 */
export type SecondStep = 'none' | 'setup' | 'required' | 'code' | 'ok';

const STEPS: readonly string[] = ['none', 'setup', 'required', 'code', 'ok'];
export const CODE_LENGTH = 6;

export const isSecondStepPending = (step: SecondStep): boolean => step !== 'none' && step !== 'ok';

/** Null when it could not be read: keep what was known, the server still enforces it. */
export const getSecondStep = async (): Promise<SecondStep | null> => {
  const { data, error } = await supabase.rpc('my_second_step');
  if (error || !STEPS.includes(data)) {
    if (error) logger.warn('[SecondStep] status failed', error);
    return null;
  }
  return data as SecondStep;
};

export interface AuthenticatorSetup {
  factorId: string;
  /** Typed by hand where the QR cannot be scanned. */
  secret: string;
  uri: string;
}

/** Starts adding an authenticator app, clearing any attempt that was left half done. */
export const startSetup = async (): Promise<AuthenticatorSetup> => {
  const { data: existing, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) throw listError;
  for (const factor of existing.all.filter((f) => f.status === 'unverified')) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) throw error;
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'Fixate',
    friendlyName: `Fixate ${new Date().toISOString()}`,
  });
  if (error) throw error;
  return { factorId: data.id, secret: data.totp.secret, uri: data.totp.uri };
};

/** Checks the code and raises this session; AuthContext then reloads the permissions. */
export const confirmCode = async (code: string, setupFactorId?: string): Promise<void> => {
  let ids = setupFactorId ? [setupFactorId] : [];
  if (!setupFactorId) {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    ids = data.totp.map((f) => f.id);
  }
  let lastError: unknown = new Error('no authenticator on this account');
  for (const factorId of ids) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return;
    lastError = error;
  }
  throw lastError;
};

export interface QrShape {
  /** SVG path of the dark squares. */
  path: string;
  size: number;
}

/** Drawn here, so the secret never goes to an image service. */
export const qrShape = (text: string): QrShape => {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const dark = Array.from(modules.data).flatMap((on, i) =>
    on ? [`M${i % modules.size} ${Math.floor(i / modules.size)}h1v1h-1z`] : [],
  );
  return { path: dark.join(''), size: modules.size };
};
