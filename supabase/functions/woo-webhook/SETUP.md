# Website orders (WooCommerce) -> ZAYLOW

1. Supabase > Edge Functions > Secrets: add `WOO_WEBHOOK_SECRET` = any long text you choose.
2. Deploy: `supabase functions deploy woo-webhook --no-verify-jwt`
3. WordPress admin > WooCommerce > Settings > Advanced > Webhooks > Add webhook:
   - Name: ZAYLOW, Status: Active, Topic: Order created
   - Delivery URL: https://gmbskdhdewacvsijqgxi.supabase.co/functions/v1/woo-webhook
   - Secret: the same text as step 1. Save.
4. Place a test order. It appears in ZAYLOW as WEB-<number>, status Pending.
