-- Install after migration + API deploy. Reuses the existing server token in Vault; never expose it in UI.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM vault.decrypted_secrets WHERE name='sapo_sync_token' AND length(decrypted_secret)>=32) THEN
  RAISE EXCEPTION 'Missing server token in Vault; warehouse reconciliation was not scheduled.';
 END IF;
END $$;
-- Mỗi 30 phút (trước 5 phút): chỉ là lưới an toàn cho sự kiện bỏ lỡ; mỗi lượt quét ~760 nguồn qua
-- hàng đợi sync-jobs, chạy 5 phút làm hàng đợi bận liên tục và tốn lượt gọi Edge Function.
SELECT cron.schedule('warehouse-work-assignment-reconcile','*/30 * * * *',$job$
 SELECT net.http_post(
  url:='https://taceqfnsorewelsbdckg.supabase.co/functions/v1/baogia-v2-api/api/staff/integrations/warehouse-work/reconcile',
  headers:=jsonb_build_object('content-type','application/json','authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='sapo_sync_token')),
  body:='{}'::jsonb,timeout_milliseconds:=120000);
$job$);
SELECT jobname,schedule,active FROM cron.job WHERE jobname='warehouse-work-assignment-reconcile';
