// COD bills imported from India Post's COD Bills Report, kept in this browser.
export interface CodBill {
  id: string;
  date: string;
  amount: number;
  status: 'Remitted' | 'Pending' | string;
  paidOn?: string;
}

export const COD_BILLS_KEY = 'zaylow_cod_bills';

export interface CodBillStore { importedAt: string; bills: CodBill[] }

export const readCodBills = (): CodBillStore | null => {
  try { const v = localStorage.getItem(COD_BILLS_KEY); return v ? (JSON.parse(v) as CodBillStore) : null; } catch { return null; }
};


// Bills are kept in the database table `cod_bills` so the site, the phone and localhost all show the same numbers.
// Until that table exists they are kept in this browser, and `shared` says which one was used.
import { supabase } from '../services/supabase';

const sb = supabase as any;
const toRow = (b: CodBill) => ({ id: b.id, bill_date: b.date, amount: b.amount, status: b.status, paid_on: b.paidOn ?? null, updated_at: new Date().toISOString() });

export const loadCodBills = async (): Promise<{ store: CodBillStore | null; shared: boolean }> => {
  try {
    const all: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('cod_bills').select('*').order('id').range(from, from + 999);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    if (all.length === 0) return { store: readCodBills(), shared: true };
    const latest = all.reduce((m, r) => (String(r.updated_at) > m ? String(r.updated_at) : m), '');
    return { store: { importedAt: latest, bills: all.map((r) => ({ id: r.id, date: r.bill_date || '', amount: Number(r.amount) || 0, status: r.status || '', paidOn: r.paid_on || undefined })) }, shared: true };
  } catch {
    return { store: readCodBills(), shared: false };
  }
};

/** Saves to the database when the table exists, and always keeps a copy in this browser. Returns where it was saved. */
export const saveCodBills = async (incoming: CodBill[]): Promise<'shared' | 'browser'> => {
  const known = await loadCodBills();
  const have = new Map<string, CodBill>((known.store?.bills || []).map((b) => [b.id, b]));
  // an older export must never turn a bill that is already Remitted back into Pending
  const bills = incoming.map((b) => { const old = have.get(b.id); return old && /remit/i.test(old.status) && !/remit/i.test(b.status) ? old : b; });
  const existing = readCodBills();
  const merged = new Map<string, CodBill>((existing?.bills || []).map((b) => [b.id, b]));
  bills.forEach((b) => merged.set(b.id, b));
  try { localStorage.setItem(COD_BILLS_KEY, JSON.stringify({ importedAt: new Date().toISOString(), bills: [...merged.values()] })); } catch { /* storage unavailable */ }
  try {
    for (let i = 0; i < bills.length; i += 300) {
      const { error } = await sb.from('cod_bills').upsert(bills.slice(i, i + 300).map(toRow));
      if (error) throw error;
    }
    return 'shared';
  } catch {
    return 'browser';
  }
};
