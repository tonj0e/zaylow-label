import { supabase } from './supabase';

const db = supabase as any;

export interface Influencer { id: string; name: string; platform: string; handle: string | null; followers: number | null; phone: string | null; city: string | null; address_line: string | null; district: string | null; state: string | null; pincode: string | null; note: string | null; created_at?: string }
export interface Gift { id: string; influencer_id: string; gift_date: string; product: string; qty: number; cost: number; shipping: number; tracking: string | null; order_id: string | null; status: string; post_link: string | null; note: string | null }
export const GIFT_STATUS = ['To send', 'Sent', 'Delivered', 'Posted'] as const;
export const PLATFORMS = ['Instagram', 'YouTube', 'Facebook', 'Other'] as const;

const num = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
export const influencerError = (e: any): string => {
  const m = String(e?.message || e || '');
  if (/influencer|schema cache|does not exist|42P01|PGRST205/i.test(m)) return 'The influencer tables are not in the database yet. Run the Influencers SQL in Supabase first.';
  return m || 'Something went wrong. Try again.';
};

export const InfluencerService = {
  async list(): Promise<{ people: Influencer[]; gifts: Gift[] }> {
    const [a, b] = await Promise.all([
      db.from('influencers').select('*').order('created_at', { ascending: false }),
      db.from('influencer_gifts').select('*').order('gift_date', { ascending: false }),
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    return {
      people: (a.data || []).map((p: any) => ({ ...p, followers: p.followers === null ? null : num(p.followers) })),
      gifts: (b.data || []).map((g: any) => ({ ...g, qty: num(g.qty), cost: num(g.cost), shipping: num(g.shipping) })),
    };
  },
  async savePerson(p: Partial<Influencer> & { name: string }) {
    const row = { name: p.name, platform: p.platform || 'Instagram', handle: p.handle || null, followers: p.followers ?? null, phone: p.phone || null, city: p.city || null, address_line: p.address_line || null, district: p.district || null, state: p.state || null, pincode: p.pincode || null, note: p.note || null };
    const { error } = p.id ? await db.from('influencers').update(row).eq('id', p.id) : await db.from('influencers').insert(row);
    if (error) throw error;
  },
  async removePerson(id: string) {
    const { error } = await db.from('influencers').delete().eq('id', id);
    if (error) throw error;
  },
  async saveGift(g: Partial<Gift> & { influencer_id: string; product: string }) {
    const row = { influencer_id: g.influencer_id, gift_date: g.gift_date, product: g.product, qty: g.qty || 1, cost: g.cost || 0, shipping: g.shipping || 0, tracking: g.tracking || null, status: g.status || 'To send', post_link: g.post_link || null, note: g.note || null };
    // editing a gift must never cut its link to the order
    const full = g.id && g.order_id === undefined ? row : { ...row, order_id: g.order_id || null };
    const { error } = g.id ? await db.from('influencer_gifts').update(full).eq('id', g.id) : await db.from('influencer_gifts').insert(full);
    if (error) throw error;
  },
  async removeGift(id: string) {
    const { error } = await db.from('influencer_gifts').delete().eq('id', id);
    if (error) throw error;
  },
};
