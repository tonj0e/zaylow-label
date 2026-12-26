/**
 * Supabase Edge Function: order-push
 * 1) Called by a Database Webhook when a row is added to "orders": sends a phone notification for each new website or CRM order.
 * 2) Called by the app with {"action":"key"}: returns the public key the phone needs to subscribe.
 * Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...), PUSH_WEBHOOK_SECRET (the same text sent in the webhook's x-push-secret header).
 * Verify JWT: OFF (the Database Webhook has no sign-in). The webhook is checked by its secret; "key" returns only the public key.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const pub = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const priv = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const subject = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com';
  const body = await req.json().catch(() => null) as any;

  if (body?.action === 'key') return json({ key: pub });
  if (!pub || !priv) return json({ error: 'VAPID keys are not set' }, 500);

  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET') || '';
  if (!secret || req.headers.get('x-push-secret') !== secret) return json({ error: 'Not allowed' }, 401);

  const row = body?.record;
  if (body?.type !== 'INSERT' || !row) return json({ ok: true, skipped: 'not a new order' });
  const remarks = String(row.remarks || '');
  if (!/WEB:1|CRM:1/.test(remarks)) return json({ ok: true, skipped: 'not a website or CRM order' });

  const paid = /Prepaid/i.test(String(row.payment_type || ''));
  const amount = paid ? 'Prepaid' : `COD ₹${Number(row.cod_amount) || 0}`;
  const payload = JSON.stringify({
    title: /CRM:1/.test(remarks) ? 'New CRM order' : 'New website order',
    body: `${row.customer_name || 'Customer'} · ${amount}${row.city ? ' · ' + row.city : ''}`,
    url: '/',
    tag: `order-${row.inventory_id}`,
  });

  webpush.setVapidDetails(subject, pub, priv);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  let sent = 0;
  await Promise.all((subs || []).map(async (s: any) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', s.id); }
  }));
  return json({ ok: true, sent });
});
