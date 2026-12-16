/**
 * Supabase Edge Function: send-text-to-crm
 * Sends one plain WhatsApp text (the tracking message) to a customer through the WhatsApp CRM.
 * Secrets: CRM_API_KEY (needs the messages:send permission), CRM_BASE_URL (optional).
 * Keep "Verify JWT" ON: only the signed-in warehouse can call it.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = Deno.env.get('CRM_API_KEY') || '';
  if (!key) return json({ error: 'CRM_API_KEY is not set yet.' }, 500);
  const base = (Deno.env.get('CRM_BASE_URL') || 'https://discreet-teal-duck-44.hostingersite.com').replace(/\/$/, '');

  const b = await req.json().catch(() => null) as { phone?: string; name?: string; text?: string } | null;
  const digits = String(b?.phone || '').replace(/\D/g, '');
  const text = String(b?.text || '').slice(0, 1500);
  if (digits.length < 10 || !text) return json({ error: 'The phone number or the message is missing.' }, 400);
  const to = '+' + (digits.length === 10 ? '91' + digits : digits);

  const res = await fetch(`${base}/api/v1/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ to, name: b?.name || undefined, type: 'text', text }),
  });
  if (res.ok) return json({ ok: true });
  let msg = '';
  try { const j = await res.json(); msg = String(j?.error?.message || j?.message || ''); } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) return json({ error: 'The CRM did not accept the key. Check CRM_API_KEY.' }, 502);
  if (/24|window|session|template/i.test(msg)) return json({ error: 'Customer window closed (more than 24 hours since their last message). Send it by hand.' }, 502);
  return json({ error: msg || `The CRM could not send it (error ${res.status}).` }, 502);
});
