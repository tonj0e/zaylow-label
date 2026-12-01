import { supabase } from './supabase';

const db = supabase as any;

/** Small settings kept in the database (table app_kv) so every computer and phone uses the same ones. Returns null when nothing is saved or the table is missing. */
export const loadShared = async <T,>(key: string): Promise<T | null> => {
  try {
    const { data, error } = await db.from('app_kv').select('value').eq('key', key).maybeSingle();
    if (error || !data) return null;
    return data.value as T;
  } catch { return null; }
};

export const saveShared = async (key: string, value: unknown): Promise<void> => {
  try { await db.from('app_kv').upsert({ key, value, updated_at: new Date().toISOString() }); } catch { /* the browser copy still works */ }
};
