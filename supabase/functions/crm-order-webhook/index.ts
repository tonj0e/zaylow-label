/**
 * Supabase Edge Function: crm-order-webhook
 * Receives a confirmed order (COD advance paid, or paid in full) from the WhatsApp CRM and saves it in ZAYLOW
 * as a Pending order, tagged CRM:1, so the warehouse can pack it. Safe to receive the same order twice.
 * Secret: CRM_WEBHOOK_SECRET (the same text set in the CRM's WAREHOUSE_WEBHOOK_SECRET).
 * The CRM signs the raw body with HMAC SHA-256 (base64) in the header x-crm-signature.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function validSignature(body: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(body))) === signature;
}

const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1);

/** Pick the stock product that shares the most words with the CRM's product name (same idea as woo-webhook). */
async function stockName(supabase: any, wanted: string): Promise<string> {
  const { data } = await supabase.from('inventory_items').select('product_name').limit(5000);
  const names = [...new Set((data || []).map((r: any) => r.product_name).filter(Boolean))] as string[];
  const want = new Set(words(wanted));
  let best = ''; let bestScore = 0;
  for (const n of names) {
    const w = words(n);
    const hit = w.filter((x) => want.has(x)).length;
    const score = hit / Math.max(w.length, want.size);
    if (hit >= 2 && score > bestScore) { best = n; bestScore = score; }
  }
  return best || wanted;
}

/** City and district from the pincode (India Post's public lookup). Blank if it cannot be found: never blocks the order. */
async function lookupPincode(pin: string): Promise<{ city: string; district: string; state: string }> {
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(4000) });
    const j = await res.json();
    const po = j?.[0]?.PostOffice?.[0];
    if (!po) return { city: '', district: '', state: '' };
    const block = po.Block && po.Block !== 'NA' ? po.Block : po.Name;
    return { city: String(block || ''), district: String(po.District || ''), state: String(po.State || '') };
  } catch {
    return { city: '', district: '', state: '' };
  }
}

const clean = (v: unknown, max = 200) => String(v ?? '').replace(/[\r\n|]+/g, ' ').trim().slice(0, max);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const raw = await req.text();
  const secret = Deno.env.get('CRM_WEBHOOK_SECRET') || '';
  if (!secret) return new Response('CRM_WEBHOOK_SECRET not set', { status: 500 });
  if (!(await validSignature(raw, req.headers.get('x-crm-signature'), secret))) {
    return new Response('Bad signature', { status: 401 });
  }

  let o: any;
  try { o = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  const orderKey = clean(o?.order_key, 64).replace(/[^A-Za-z0-9-]/g, '');
  if (!orderKey) return new Response('No order_key', { status: 400 });

  const mobile = String(o.mobile || '').replace(/\D/g, '').slice(-10);
  if (!clean(o.name) || mobile.length !== 10) return new Response('Missing name or mobile', { status: 422 });

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  // Short, label-friendly ID (the CRM's own id is a long UUID that does not fit the label): CRM-4BDE64AD
  const inventoryId = `CRM-${orderKey.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

  const total = Math.round(Number(o.total) || 699);
  const paid = Math.min(total, Math.round(Number(o.amount_paid) || 0));
  const cod = paid < total;

  const { data: existing } = await supabase.from('orders').select('inventory_id, payment_type, remarks').eq('inventory_id', inventoryId).limit(1).maybeSingle();
  if (existing) {
    // Same order again: if the customer has now paid in full, make it Prepaid with no COD amount. Never go backwards.
    if (!cod && existing.payment_type !== 'Prepaid') {
      const remarks = /ADV:\d+/.test(existing.remarks || '')
        ? existing.remarks.replace(/ADV:\d+/, `ADV:${paid}`)
        : `${existing.remarks || ''} ADV:${paid}`.trim();
      const { error: upErr } = await supabase.from('orders').update({ payment_type: 'Prepaid', cod_amount: 0, remarks }).eq('inventory_id', inventoryId);
      if (upErr) return new Response(`Update failed: ${upErr.message}`, { status: 500 });
      return new Response('updated to prepaid');
    }
    return new Response('already saved');
  }

  const pincode = String(o.pincode || '').replace(/\D/g, '').slice(0, 6);
  const place = await lookupPincode(pincode);
  const product = await stockName(supabase, clean(o.product_name) || 'Period Massager Premium');

  // Gift hamper, card message and colour from the chat: shown to the packer. Typed words must not look like our remarks tags.
  const note = clean(o.note, 450).replace(/\b(HOLD|HUB|REPL|WEB|CRM|QTY|ADV|CTN|PRD|DST|LMK|DLV|WCP|PKV|PKS):/gi, '$1 ');
  const remarks = `${note} CRM:1 QTY:1 ${paid > 0 ? `ADV:${paid} ` : ''}DST:${clean(o.district, 60) || place.district}`.trim();

  const { error } = await supabase.from('orders').insert({
    inventory_id: inventoryId,
    date: new Date().toISOString(),
    customer_name: clean(o.name, 100),
    mobile,
    house_name: `${clean(o.house, 150)} ${clean(o.street, 200)}`.trim(),
    city: clean(o.city, 80) || place.city,
    state: clean(o.state, 60) || place.state,
    pincode,
    payment_type: cod ? 'COD' : 'Prepaid',
    cod_amount: cod ? total - paid : 0,
    courier: 'India Post',
    product_name: product,
    product_id: '',
    status: 'Pending',
    remarks,
  });
  if (error) return new Response(`Save failed: ${error.message}`, { status: 500 });

  // Pick one in-stock unit of this product and reserve it for the order: what the carton + product scan does by hand.
  // Lowest SKU first, so returned units in older cartons are used before new ones. The order keeps CTN:<carton id> PRD:<sku>, the same as a hand scan.
  // Best effort: if nothing is in stock, or anything fails, the order stays unassigned and is scanned by hand as before.
  let assigned = '';
  try {
    const { data: units } = await supabase.from('inventory_items').select('id, sku, carton_id')
      .eq('product_name', product).eq('status', 'In Stock').not('carton_id', 'is', null).order('sku').limit(5);
    for (const u of units || []) {
      const { data: got } = await supabase.from('inventory_items').update({
        order_id: inventoryId, customer_name: clean(o.name, 100), status: 'Reserved',
        reserved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq('id', u.id).eq('status', 'In Stock').select('id');
      if (!got || got.length === 0) continue; // someone else took it a moment ago: try the next one
      const ctn = String(u.carton_id).replace(/\s+/g, '');
      const prd = String(u.sku || u.id).replace(/\s+/g, '');
      const withIds = remarks.replace(/(QTY:\d+(?: ADV:\d+)?)/, `$1 CTN:${ctn} PRD:${prd}`);
      const { error: upErr } = await supabase.from('orders').update({ remarks: withIds }).eq('inventory_id', inventoryId);
      if (upErr) { // could not record it on the order: give the unit back so stock is not stuck
        await supabase.from('inventory_items').update({ status: 'In Stock', order_id: null, customer_name: null, reserved_at: null }).eq('id', u.id);
      } else assigned = prd;
      break;
    }
  } catch { /* leave it unassigned */ }

  return new Response(assigned ? `saved, unit ${assigned}` : 'saved');
});
