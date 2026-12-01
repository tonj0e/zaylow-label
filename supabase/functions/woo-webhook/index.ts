/**
 * Supabase Edge Function: woo-webhook
 * Receives "Order created" webhooks from the WooCommerce website and saves each order in ZAYLOW,
 * tagged WEB:1 so the app can show it under "Website orders". Safe to receive the same order twice.
 * Secret: WOO_WEBHOOK_SECRET (the same text typed in WooCommerce > Advanced > Webhooks > Secret).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function validSignature(body: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = b64(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  return expected === signature;
}

Deno.serve(async (req) => {
  const raw = await req.text();
  const secret = Deno.env.get('WOO_WEBHOOK_SECRET') || '';
  if (!secret) return new Response('WOO_WEBHOOK_SECRET not set', { status: 500 });

  // WooCommerce sends a plain ping (webhook_id=...) when you save a webhook: answer OK
  if (raw.startsWith('webhook_id=')) return new Response('ok');

  if (!(await validSignature(raw, req.headers.get('x-wc-webhook-signature'), secret))) {
    return new Response('Bad signature', { status: 401 });
  }

  let o: any;
  try { o = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  if (!o?.id) return new Response('No order id', { status: 400 });

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const inventoryId = `WEB-${o.id}`;

  const { data: existing } = await supabase.from('orders').select('inventory_id').eq('inventory_id', inventoryId).limit(1).maybeSingle();
  if (existing) return new Response('already saved');

  const b = o.shipping?.address_1 ? o.shipping : o.billing || {};
  const items: any[] = o.line_items || [];
  const qty = items.reduce((n, i) => n + (Number(i.quantity) || 0), 0) || 1;
  const names = items.map((i) => (i.quantity > 1 ? `${i.name} x${i.quantity}` : i.name)).join(', ') || 'Website order';
  const total = Math.round(parseFloat(o.total || '0'));
  const cod = o.payment_method === 'cod';
  const note = (o.customer_note || '').replace(/[\r\n|]+/g, ' ').trim();
  const district = (b.city || '').trim();
  const email = (o.billing?.email || '').trim();

  const remarks = `${note ? note + ' ' : ''}WEB:1${email ? ` EML:${email}` : ''} WOO:${o.id} QTY:${qty}${cod ? '' : ` ADV:${total}`} DST:${district}`;

  const { error } = await supabase.from('orders').insert({
    inventory_id: inventoryId,
    date: o.date_created_gmt ? `${o.date_created_gmt}Z` : new Date().toISOString(),
    customer_name: `${b.first_name || o.billing?.first_name || ''} ${b.last_name || o.billing?.last_name || ''}`.trim() || 'Website customer',
    mobile: (o.billing?.phone || b.phone || '').replace(/\D/g, '').slice(-10),
    house_name: `${b.address_1 || ''} ${b.address_2 || ''}`.trim(),
    city: b.city || '',
    state: b.state || '',
    pincode: b.postcode || '',
    payment_type: cod ? 'COD' : 'Prepaid',
    cod_amount: total,
    courier: 'India Post',
    product_name: names,
    product_id: '',
    status: 'Pending',
    remarks,
  });
  if (error) return new Response(`Save failed: ${error.message}`, { status: 500 });
  return new Response('saved');
});
