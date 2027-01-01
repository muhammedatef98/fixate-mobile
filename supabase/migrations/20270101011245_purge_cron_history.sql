-- The scheduler logs every run and never cleans up. Keep the last 7 days.
select cron.schedule('purge-cron-history', '30 2 * * *',
  $$ delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days' $$);
