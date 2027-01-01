/**
 * Texts the admin area can change without an app update. They sit next to the
 * platform settings (readable by everyone, written by admins) under `content_`
 * keys, and every one of them has a built-in fallback.
 */
import { supabase } from './supabaseClient';
import { upsertPlatformSetting } from './platformSettingsService';
import { logger } from '../utils/logger';
import type { DeviceTypeRow } from '../utils/appContent';

export type LegalDoc = 'terms' | 'privacy';
export const CONTENT_KEYS = {
  contact: 'content_contact',
  faqs: 'content_faqs',
  legal: (doc: LegalDoc, language: 'ar' | 'en') => `content_${doc}_${language}`,
} as const;

/** The saved value, or null when there is none. Throws when it cannot be read. */
export const readContent = async (key: string): Promise<unknown> => {
  const { data, error } = await supabase.from('platform_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
};

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

/** For the app's own screens: cached, and null (the built-in text) on failure. */
export const getContent = async (key: string): Promise<unknown> => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const value = await readContent(key);
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    logger.warn('app content unavailable, using the built-in text', e);
    return null;
  }
};

export const saveContent = async (key: string, value: string | object): Promise<void> => {
  await upsertPlatformSetting(key, value);
  cache.delete(key);
};

/** Throws on failure; the request screen then keeps its built-in list. */
export const listDeviceTypes = async (): Promise<DeviceTypeRow[]> => {
  const { data, error } = await supabase
    .from('request_device_types')
    .select('id, code, name_ar, name_en, enabled, sort_order')
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as DeviceTypeRow[];
};

export const updateDeviceType = async (id: string, patch: Partial<Omit<DeviceTypeRow, 'id' | 'code'>>): Promise<void> => {
  const { error, count } = await supabase.from('request_device_types').update(patch, { count: 'exact' }).eq('id', id);
  if (error) throw error;
  if (!count) throw new Error('not allowed');
};
