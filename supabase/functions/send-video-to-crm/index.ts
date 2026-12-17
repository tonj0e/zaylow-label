/**
 * Supabase Edge Function: send-video-to-crm
 * The packing video window sends the video (and, for Premium, the warranty card picture) here.
 * It keeps a public copy in the packing-videos storage bucket and asks the WhatsApp CRM to send it to the customer.
 * Secrets: CRM_API_KEY (a CRM API key with the messages:send permission), CRM_BASE_URL (optional, the CRM web address).
 * Needs a signed-in warehouse user (the normal Supabase sign-in check stays on).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const BUCKET = 'packing-videos';

/** Sends one message through the CRM's public API. Returns a plain sentence on failure. */
async function crmSend(base: string, key: string, payload: Record<string, unknown>): Promise<string | null> {
  const res = await fetch(`${base.replace(/\/$/, '')}/api/v1/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(payload),
  });
  if (res.ok) return null;
  let msg = '';
  try { const j = await res.json(); msg = String(j?.error?.message || j?.message || ''); } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) return 'The CRM did not accept the key. Check CRM_API_KEY (it needs the messages:send permission).';
  if (/24|window|session|template/i.test(msg)) return 'Customer window closed (more than 24 hours since their last message). Send the video manually.';
  return msg || `The CRM could not send it (error ${res.status}).`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const key = Deno.env.get('CRM_API_KEY') || '';
  if (!key) return json({ error: 'CRM_API_KEY is not set yet. Add it in Supabase > Edge Functions > Secrets.' }, 500);
  const base = Deno.env.get('CRM_BASE_URL') || 'https://discreet-teal-duck-44.hostingersite.com';

  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: 'Send the video as a form.' }, 400);
  const video = form.get('video');
  const card = form.get('card');
  const orderId = String(form.get('orderId') || '').replace(/[^A-Za-z0-9_-]/g, '');
  const text = String(form.get('text') || '').slice(0, 1000);
  const digits = String(form.get('phone') || '').replace(/\D/g, '');
  const name = String(form.get('name') || '').slice(0, 100);
  if (!(video instanceof File) || !orderId) return json({ error: 'The video or the order is missing.' }, 400);
  if (digits.length < 10) return json({ error: 'This order has no valid phone number.' }, 400);
  const to = '+' + (digits.length === 10 ? '91' + digits : digits);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const stamp = Date.now();
  const put = async (file: File, path: string) => {
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: true });
    if (error) throw new Error(`Could not store the file: ${error.message}`);
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  };

  try {
    if (!(video.type || '').includes('mp4')) return json({ error: 'WhatsApp only takes MP4 videos. This video was recorded as WebM: record it again on the phone, or send it by hand.' }, 400);
    const videoUrl = await put(video, `${orderId}/${stamp}.mp4`);

    // WhatsApp plays a video inline only up to 16 MB. A bigger video is sent as a file (limit 100 MB): the customer taps it to play.
    const big = video.size > 15.5 * 1024 * 1024;
    if (video.size > 95 * 1024 * 1024) return json({ error: 'This video is bigger than 95 MB. Record a shorter video.' }, 400);
    const err = big
      ? await crmSend(base, key, { to, name: name || undefined, type: 'document', media_url: videoUrl, filename: 'zaylow-packing-video.mp4', text })
      : await crmSend(base, key, { to, name: name || undefined, type: 'video', media_url: videoUrl, text });
    if (err) return json({ error: err }, 502);

    if (card instanceof File) {
      const cardUrl = await put(card, `${orderId}/${stamp}-card.png`);
      const cerr = await crmSend(base, key, { to, type: 'image', media_url: cardUrl, text: 'Your ZAYLOW digital warranty card.' });
      if (cerr) return json({ ok: true, warning: 'The video was sent but the warranty card was not: ' + cerr });
    }
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message || 'Something went wrong.' }, 500);
  }
});
